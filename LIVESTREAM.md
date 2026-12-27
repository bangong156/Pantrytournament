# Camera LIVE trên Giaipantry

## Vận hành tại sân

1. Vào giải với quyền điều hành. Chọn **Camera LIVE** ở thanh điều hướng hoặc trong **ĐIỀU HÀNH**, bấm **Tạo mã**. Mã có 8 chữ số, hiệu lực 12 giờ và dùng chung các nội dung của giải. Đổi mã chỉ chặn ghép máy mới bằng mã cũ. Bấm **Ngắt máy** để thu hồi quyền của máy đã ghép.
2. Trên điện thoại, mở [trang camera](https://giaipantry.com/livedevice) bằng Safari hoặc Chrome qua HTTPS. Chọn giải, số máy riêng từ 01 đến 10 và nhập mã. Số máy giúp nhận diện điện thoại. Sân hiển thị theo trận được gán.
3. Kiểm tra tùy chọn **Ghi hình và đăng video xem lại công khai** trước khi ghép. Trang camera chọn sẵn tùy chọn này. Đường phát bằng QR riêng từng trận có tùy chọn tương tự, mặc định tắt. Chỉ ghi và công khai khi đã có sự đồng ý cần thiết. Dung lượng lưu và lượt xem dùng tài khoản Cloudflare của giải.
4. Xoay ngang, cho phép camera và micro. Giữ trang ở phía trước và cắm sạc. Khi máy báo **Sẵn sàng**, điều hành có thể bắt đầu truyền cả hình và tiếng. Chọn đúng nội dung, trận và máy rồi bấm **Gán và phát**. Kiểm tra nhãn **LIVE** sau khi kết nối được xác nhận.
5. Khán giả vào mục **LIVE** của giải hoặc chọn trận trực tiếp trên trang chủ. Dùng danh sách sân trong trình phát để đổi trận. Bảng điểm cập nhật riêng từ dữ liệu trọng tài.
6. Khi trận hoàn tất, thiết bị dừng phát theo mốc kết thúc cộng 5 giây. Mạng chậm hoặc điện thoại chạy nền có thể làm trễ. Máy giữ camera ở chế độ chờ để nhận trận sau. Có thể dừng sớm bằng **Dừng phiên** hoặc **Dừng LIVE**. Cuối buổi, tắt camera và ngắt máy.

## Ghi hình và xem lại

Máy ghi từng phần bằng MediaRecorder vào IndexedDB. Sau khi dừng, máy tải trực tiếp từng phần lên Cloudflare Stream qua tus. Có thể gán trận mới trong lúc tải. Bản ghi lưu hình và tiếng camera. Bảng điểm trực tiếp là lớp riêng của trình xem.

Giữ nguyên tab đến khi báo tải xong. Nếu kết nối kém, thử tải lại hoặc lưu tệp về máy trước khi đóng tab. Quyền tạo lượt tải hết hạn sau 6 giờ tính từ khi dừng. Nếu tải lại trang trong cùng tab, ứng dụng thử tiếp tục các lượt tải đã xếp hàng. Đóng tab hoặc hết bộ nhớ trong lúc ghi có thể làm mất bản ghi. Video chỉ hiện **Xem lại** khi Cloudflare báo sẵn sàng và trận vẫn thuộc đúng nội dung.

## Triển khai và kiểm tra

Dùng migration `supabase/migrations/20261227160113_match_video_devices.sql` trên dự án đã có bảng phiên LIVE. Các Netlify Functions dùng lại `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` có quyền Stream và `VIDEO_ENCRYPTION_KEY` dài 32 byte mã hóa base64. Không đưa các khóa này vào ứng dụng khách.

Chạy `npm run build` và `node --test tests/video*.test.mjs`. Trước giải, thử một trận với một điện thoại và một máy xem, xác minh hình tiếng, điểm, dừng, xem lại và ghép trận kế tiếp. Sau đó tăng dần số máy để đo khả năng tải lên thực tế của mạng sân.
