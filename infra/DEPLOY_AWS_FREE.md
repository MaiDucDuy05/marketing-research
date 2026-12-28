# Hướng dẫn Deploy miễn phí trên AWS Free Tier (`t3.micro` + Terraform)

Kiến trúc tối ưu cho tài khoản AWS còn **Free Tier 12 tháng đầu**:
- **EC2 `t3.micro`** (`ap-southeast-1` Singapore, `14 GB gp3` — cộng `16 GB` của `hanzi-srs-mvp` = đúng **`30 GB` Free Tier**, **swap 2 GB** chống tràn RAM).
- **Không build frontend trên EC2:** build sẵn trên máy Windows (`VITE_API_URL=same-origin` để tự nhận IP động/domain qua `window.location.origin`), đóng gói đưa lên **S3 private bucket** cùng bản dump nén `ninhbinh_mr.dump`.
- **Caddy** tự phục vụ `frontend/dist` và proxy `/api/*` → `backend:4000` (cùng origin nên không lo CORS; đóng hẳn cổng `4000` & `5432` ra Internet).
- **Quản trị bằng AWS SSM Session Manager** (không cần mở cổng SSH `22`).

> **Cảnh báo chi phí:** Free Tier miễn phí `750 giờ/tháng` `t3.micro`, `30 GB` EBS và `750 giờ/tháng` Public IPv4 **chỉ trong 12 tháng đầu** (và `5 GB` S3). Hãy bật **Billing Alarm `\$1`** trong AWS Console (region `us-east-1` → Billing → Budgets) trước khi deploy!

---

## Bước 1 — Commit code mới lên GitHub (không push `.env` hay `*.tfvars`)

EC2 sẽ `git clone` trực tiếp từ nhánh `main`, nên cần push các file mới (`backend/server.mjs`, `frontend/src/App.tsx`, `docker-compose.prod.yml`, `infra/`, `.dockerignore`, `.gitignore`) lên repo `MaiDucDuy05/marketing-research`.

## Bước 2 — Cài `terraform` và `aws` CLI (1 lần trên Windows)

Mở PowerShell mới:

```powershell
winget install Hashicorp.Terraform Amazon.AWSCLI
```

Sau đó mở lại terminal và cấu hình IAM User (cần quyền EC2/S3/IAM/VPC/SSM):

```powershell
aws configure
# Default region name: ap-southeast-1
```

## Bước 3 — Điền biến Terraform

```powershell
Copy-Item infra\terraform\terraform.tfvars.example infra\terraform\terraform.tfvars
```

Mở `infra\terraform\terraform.tfvars` và điền:
- `postgres_password`: mật khẩu mạnh (nên dùng chữ + số + `-_` để tránh ký tự đặc biệt bash như `$`, `#`, `'`).
- `wemap_token`: copy từ `.env` (hoặc để trống nếu không cần backend gọi WeMap).
- `domain_name`: để `""` nếu chạy HTTP qua IP công khai; hoặc điền domain miễn phí (vd. `ninhbinh-mr.duckdns.org` trỏ về IP EC2 sau Bước 4) để Caddy tự cấp **HTTPS**.
- `gemini_api_key` / `bedrock_api_key`: tùy chọn (để trống vẫn chạy AI Copilot nội bộ trên PostGIS).

## Bước 4 — Tạo hạ tầng AWS bằng Terraform

```powershell
cd infra\terraform
terraform init
terraform apply
```

Ghi lại output sau khi chạy xong (`s3_bucket_name`, `app_url`, `ssm_sync_command`).

## Bước 5 — Dump DB, build Frontend & upload lên S3

Quay về thư mục gốc repo:

```powershell
cd ..\..
.\infra\package-and-upload.ps1 -BucketName "<s3_bucket_name>"
```

Lệnh này sẽ:
1. Nén toàn bộ `ninhbinh_mr` (`706 MB`) từ container local thành `deploy-artifacts/ninhbinh_mr.dump` (~150–250 MB).
2. Build `frontend/dist` cục bộ (`VITE_API_URL=same-origin`) và nén thành `deploy-artifacts/frontend-dist.tar.gz`.
3. Upload cả 2 file lên S3 bucket riêng tư.

## Bước 6 — Kích hoạt đồng bộ & nạp dữ liệu trên EC2 (không cần SSH)

Chạy đúng lệnh `ssm_sync_command` mà Terraform in ra, hoặc vào **AWS Console → EC2 → Connect → Session Manager** và chạy:

```bash
sudo /opt/app/sync-and-start.sh
```

Xem tiến trình bootstrap nếu cần:

```bash
sudo tail -n 100 /var/log/ninhbinh-bootstrap.log
```

Sau ~2–4 phút, mở `app_url` (hoặc `http://<public_ip>/api/health`) để nghiệm thu cả 5 tab (`Bản đồ GIS 2D/3D`, `Phân tích BI`, `Kho dữ liệu`, `Dữ liệu nội bộ`, `Nghiên cứu 4 bước`).

---

## Khi cập nhật code sau này

- Sửa backend → push GitHub → chạy qua SSM: `cd /opt/app && sudo git pull && sudo docker compose -f docker-compose.prod.yml up -d --build backend`.
- Sửa frontend → chạy lại `.\infra\package-and-upload.ps1 -BucketName "<s3_bucket_name>" -SkipDbDump` → chạy `sudo /opt/app/sync-and-start.sh` qua SSM.
- **Tắt máy tạm khi không thuyết trình** (giữ nguyên dữ liệu): `aws ec2 stop-instances --instance-ids <id> --region ap-southeast-1`. *(Lưu ý: public IP tự cấp có thể đổi khi bật lại, nhưng frontend dùng `same-origin` nên KHÔNG cần build lại!)*

## Dọn sạch hoàn toàn sau khi bảo vệ (0đ)

```powershell
cd infra\terraform
terraform destroy
```
