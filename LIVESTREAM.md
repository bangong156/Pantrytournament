# Camera LIVE trên Giaipantry

## Vận hành tại sân

1. Vào giải với quyền điều hành. Chọn **Camera LIVE** ở thanh điều hướng hoặc trong **ĐIỀU HÀNH**, bấm **Tạo mã**. Mã có 8 chữ số, hiệu lực 12 giờ và dùng chung các nội dung của giải. Đổi mã chỉ chặn ghép máy mới bằng mã cũ. Bấm **Ngắt máy** để thu hồi quyền của máy đã ghép.
2. Trên điện thoại, mở [trang camera](https://giaipantry.com/livedevice) bằng Safari hoặc Chrome qua HTTPS. Chọn giải, số máy riêng từ 01 đến 10 và nhập mã. Số máy giúp nhận diện điện thoại. Mỗi số máy đại diện cho một điện thoại. Nên dán số lên chân máy để đối chiếu đúng sân thực tế.
3. Kiểm tra tùy chọn **Ghi hình và đăng video xem lại công khai** trước khi ghép. Trang camera chọn sẵn tùy chọn này. Chỉ ghi và công khai khi đã có sự đồng ý cần thiết. Dung lượng lưu và lượt xem dùng tài khoản Cloudflare của giải.
4. Xoay ngang, cho phép camera và micro. Giữ trang ở phía trước và cắm sạc. Trong **Điều hành → Camera LIVE**, chọn **Phát theo sân** trên từng máy rồi bấm **Gắn sân**. Ví dụ máy 03 ở sân 3. Mỗi sân chỉ có một máy cố định trong toàn giải. Máy mới ghép vào cùng số máy phải được gắn lại. Có thể đóng trang điều hành sau khi thiết lập.
5. Trọng tài kiểm tra **Sân thi đấu** trước khi bắt đầu. Chọn sân đã được gọi hoặc chọn sân trống, theo quy định check-in của giải. Khi chưa có sân, chọn **Chưa xếp sân** để tiếp tục chấm điểm mà không kích hoạt camera tự động. Chỉ trận đang đánh ở đúng sân mới kích hoạt máy. Hãy đợi máy báo **Đang LIVE** trước khi giao bóng đầu tiên.
6. Với đôi và MLP Mini, chọn sân cùng lúc với người giao bóng. Với knockout, bấm **Bắt đầu trận** trong bảng điểm, mỗi lần cộng trừ điểm được lưu ngay. Với MLP cơ bản, bấm **Bắt đầu trận MLP** trước game đầu. Bảng điểm là tổng số game thắng. Máy tiếp tục quay qua tỉ số 2–2 và DreamBreaker.
7. Khi trọng tài hoàn tất trận, thiết bị dừng theo mốc kết thúc cộng 5 giây rồi chờ trận tiếp theo trên cùng sân. Mạng chậm hoặc điện thoại chạy nền có thể làm trễ. Dùng **Dừng phiên** hoặc **Dừng LIVE** để bỏ qua phần còn lại của riêng trận này. Nút **Phát lại trận này** cho phép điều hành tiếp tục. Đổi sân hay chuyển sang **Thủ công** khi máy đã dừng. Nếu dùng thủ công, chọn nội dung, trận rồi bấm **Gán và phát**. Cuối buổi, tắt camera và ngắt máy.

## Màn hình đen trên điện thoại quay

Sau 30 giây **Đang LIVE**, điện thoại hiện nền đen kèm chỉ báo phát. Chạm một lần để xem camera và bảng điểm trong 30 giây. Bỏ chọn **Màn hình đen sau 30 giây LIVE** nếu cần theo dõi khung hình liên tục. Khi chờ trận, mất kết nối hoặc chốt tỉ số, màn hình tự hiện lại.

Giữ trang camera ở phía trước và không khóa điện thoại. Lớp đen chỉ phủ phần hiển thị trên máy quay. Video phát và bản ghi vẫn lấy hình trực tiếp từ camera.

## Ghi hình và xem lại

Máy ghi từng phần bằng MediaRecorder vào IndexedDB. Sau khi dừng, máy tải trực tiếp từng phần lên Cloudflare Stream qua tus. Có thể gán trận mới trong lúc tải. Khán giả mở **LIVE** của giải, chọn trận và bấm **Xem LIVE** hoặc **Xem lại**. Khi đang xem trực tiếp có thể chuyển sân.

Video gốc lưu hình và tiếng camera trên Cloudflare Stream. Giaipantry lưu tên hai đội, sân, mã trận và từng mốc điểm trong Supabase theo từng phiên ghi hình. Trình xem lại hiển thị điểm theo thời gian video, kể cả khi tua ngược, sửa điểm hoặc tạm dừng. Chọn **Phóng to** để giữ bảng điểm khi mở rộng khung hình. Có thể ẩn hoặc hiện bảng điểm. Tệp tải về máy, bản ghi cũ không có lịch sử điểm và trình phát dự phòng chỉ có video gốc.

Giữ nguyên tab đến khi báo tải xong. Nếu kết nối kém, thử tải lại hoặc lưu tệp về máy trước khi đóng tab. Quyền tạo lượt tải hết hạn sau 6 giờ tính từ khi dừng. Nếu tải lại trang trong cùng tab, ứng dụng thử tiếp tục các lượt tải đã xếp hàng. Đóng tab hoặc hết bộ nhớ trong lúc ghi có thể làm mất bản ghi. Video chỉ hiện **Xem lại** khi Cloudflare báo sẵn sàng và trận vẫn thuộc đúng nội dung.

## Triển khai và kiểm tra

Trên dự án đã có bảng phiên LIVE và các hàm trọng tài của giải, chạy lần lượt `supabase/migrations/20261227160113_match_video_devices.sql` và `supabase/migrations/20261227235813_match_video_auto_courts.sql` trước khi cập nhật ứng dụng. Các Netlify Functions dùng lại `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` có quyền Stream và `VIDEO_ENCRYPTION_KEY` dài 32 byte mã hóa base64. Không đưa các khóa này vào ứng dụng khách.

Chạy `npm run build` và `node --test tests/video*.test.mjs`. Trước giải, thử một trận với một điện thoại và một máy xem, xác minh hình tiếng, điểm, dừng, xem lại và ghép trận kế tiếp. Sau đó tăng dần số máy để đo khả năng tải lên thực tế của mạng sân.
