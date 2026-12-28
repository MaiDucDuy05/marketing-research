import crypto from 'node:crypto';

const IMDS_BASE = 'http://169.254.169.254';
let cachedImdsCreds = null;

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function rfc3986Encode(str) {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function isTruthy(val) {
  return ['true', '1', 'yes'].includes(String(val || '').toLowerCase());
}

export function isBedrockIamEnabled() {
  return isTruthy(process.env.BEDROCK_USE_IAM) || Boolean(
    process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
  );
}

export function isBedrockEnabled() {
  return Boolean(process.env.BEDROCK_API_KEY) || isBedrockIamEnabled();
}

async function getAwsCredentials() {
  if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    return {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      sessionToken: process.env.AWS_SESSION_TOKEN || '',
    };
  }

  // Refresh IMDSv2 credentials 5 minutes before expiry
  if (cachedImdsCreds && cachedImdsCreds.expiresAt - Date.now() > 5 * 60 * 1000) {
    return cachedImdsCreds;
  }

  const tokenResp = await fetch(`${IMDS_BASE}/latest/api/token`, {
    method: 'PUT',
    headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '21600' },
    signal: AbortSignal.timeout(3000),
  });
  if (!tokenResp.ok) {
    throw new Error(`IMDSv2 token failed (HTTP ${tokenResp.status})`);
  }
  const imdsToken = await tokenResp.text();

  const roleResp = await fetch(`${IMDS_BASE}/latest/meta-data/iam/security-credentials/`, {
    headers: { 'X-aws-ec2-metadata-token': imdsToken },
    signal: AbortSignal.timeout(3000),
  });
  if (!roleResp.ok) {
    throw new Error(`IMDSv2 role lookup failed (HTTP ${roleResp.status})`);
  }
  const roleName = (await roleResp.text()).trim().split(/\r?\n/)[0];
  if (!roleName) throw new Error('EC2 instance has no IAM role attached');

  const credResp = await fetch(
    `${IMDS_BASE}/latest/meta-data/iam/security-credentials/${encodeURIComponent(roleName)}`,
    {
      headers: { 'X-aws-ec2-metadata-token': imdsToken },
      signal: AbortSignal.timeout(3000),
    }
  );
  if (!credResp.ok) {
    throw new Error(`IMDSv2 creds fetch failed (HTTP ${credResp.status})`);
  }
  const data = await credResp.json();
  cachedImdsCreds = {
    accessKeyId: data.AccessKeyId,
    secretAccessKey: data.SecretAccessKey,
    sessionToken: data.Token || '',
    expiresAt: Date.parse(data.Expiration) || Date.now() + 30 * 60 * 1000,
  };
  return cachedImdsCreds;
}

function signSigV4Headers({ host, canonicalUri, body, region, service, creds }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);

  const headerMap = {
    'content-type': 'application/json',
    host,
    'x-amz-date': amzDate,
  };
  if (creds.sessionToken) {
    headerMap['x-amz-security-token'] = creds.sessionToken;
  }

  const sortedKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headerMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    'POST',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${creds.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const out = {
    'Content-Type': 'application/json',
    'X-Amz-Date': amzDate,
    Authorization: authorization,
  };
  if (creds.sessionToken) {
    out['X-Amz-Security-Token'] = creds.sessionToken;
  }
  return out;
}

export async function bedrockConverse({
  payload,
  model = process.env.LLM_MODEL || 'apac.amazon.nova-pro-v1:0',
  region = process.env.AWS_REGION || 'ap-southeast-1',
  timeoutMs = 45000,
}) {
  const host = `bedrock-runtime.${region}.amazonaws.com`;
  const encodedModel = rfc3986Encode(model);
  const url = `https://${host}/model/${encodedModel}/converse`;
  const body = JSON.stringify(payload);

  let headers;
  if (process.env.BEDROCK_API_KEY && !isTruthy(process.env.BEDROCK_USE_IAM)) {
    headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.BEDROCK_API_KEY}`,
    };
  } else {
    const creds = await getAwsCredentials();
    // AWS SigV4 requires double-encoding non-S3 URI path segments
    const canonicalUri = `/model/${rfc3986Encode(encodedModel)}/converse`;
    headers = signSigV4Headers({
      host,
      canonicalUri,
      body,
      region,
      service: 'bedrock',
      creds,
    });
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`Bedrock HTTP ${resp.status}: ${errTxt.slice(0, 260)}`);
  }
  return resp.json();
}
