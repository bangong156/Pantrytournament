# Giaipantry trên iPhone

Bản đầu dành cho iPhone chạy iOS 16 trở lên, dùng dữ liệu của [giaipantry.com](https://giaipantry.com). Giao diện nằm trong ứng dụng. Xem giải, xem bảng điểm và nhập điểm đều cần mạng. Bản thử dùng máy chủ thật, mọi thay đổi do bạn xác nhận đều có thể ảnh hưởng giải đang diễn ra. Hãy dùng giải thử khi nhập điểm hoặc đăng ký.

## Mở bản dựng sẵn trên Mac M1

1. Mở [Xcode](https://apps.apple.com/vn/app/xcode/id497799835) một lần để cài các thành phần cần thiết. Chọn iOS Simulator ở **Settings → Components** nếu máy chưa có.
2. Đăng nhập GitHub và vào [các lần dựng Giaipantry iOS](https://github.com/bangong156/Pantrytournament/actions?query=branch%3Aios%2Fgiaipantry). Chọn lần thành công gần nhất rồi tải **Giaipantry-Simulator** trong **Artifacts**. GitHub giữ mỗi bản trong 7 ngày.
3. Giải nén cho đến khi thấy thư mục `Giaipantry` chứa cả `App.app` và `Chay-Giaipantry.command`. Mở Terminal tại thư mục đó rồi chạy `bash Chay-Giaipantry.command`. Script mở iPhone mô phỏng, cài và chạy app. Hoặc kéo `App.app` trực tiếp vào màn hình Simulator.

## Cài lên iPhone thật bằng Xcode

1. Chuẩn bị Xcode hỗ trợ phiên bản iOS trên máy và [Node.js](https://nodejs.org/) từ 22.12 trở lên. Trong **Xcode → Settings → Accounts** đăng nhập tài khoản Apple của bạn.
2. Tải [mã nguồn nhánh iOS](https://github.com/bangong156/Pantrytournament/archive/refs/heads/ios/giaipantry.zip) và giải nén trên Mac. Mở Terminal tại thư mục có `package.json`, chạy `bash Mo-Giaipantry.command`. Lần đầu cần mạng để tải thư viện.
3. Xcode mở dự án **App**. Chọn biểu tượng dự án màu xanh rồi chọn **Targets → App → Signing & Capabilities**. Bật **Automatically manage signing**, chọn **Team** của bạn. Có thể chọn **Personal Team** để thử trên máy cá nhân. Nếu tên `com.thepantry.tournament` bị trùng, đặt Bundle Identifier riêng cho bản thử.
4. Cắm iPhone, xác nhận tin cậy máy Mac và bật **Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển** trên iPhone khi được yêu cầu. Chọn iPhone trên thanh công cụ Xcode và nhấn **⌘R**.

Không gửi mật khẩu Apple, mã xác minh hoặc chứng chỉ ký ứng dụng qua tin nhắn. Bản Simulator chỉ chạy với Xcode trên Mac. Bản TestFlight và App Store cần quy trình ký và phân phối riêng.

## Thử các tính năng

- Trong **Giải đấu**, tìm tên có dấu hoặc không dấu. Chạm poster để xem thông tin. Mở giải để xem theo nội dung, bảng, trận, nhánh loại và vinh danh.
- Chạm biểu tượng lưu bên cạnh tên giải. Trong **Đã lưu**, chọn **Nhắc trước 30 phút** và cho phép thông báo. Lịch lấy theo giờ Việt Nam tại lúc đặt. Khi ban tổ chức đổi lịch, hủy và đặt lại. Bỏ lưu giải cũng hủy lịch nhắc. Danh sách chỉ lưu trên máy này.
- Từ **Trận đấu**, chạm tên đội và chọn **Theo dõi gọi sân**. App kiểm tra mỗi 15 giây trong lúc mở. Khi một trận chờ đấu có đủ hai đội và đã được xếp sân, chạm thông báo để xem trận. Tối đa 10 đội. Bỏ theo dõi trong **Đã lưu**. Chưa có thông báo gọi sân qua máy chủ khi đóng app.
- Vào **Trực tiếp** để xem các sân đang phát, hoặc **LIVE** trong từng giải để xem theo nội dung. **Xếp hạng** có bảng điểm Doubles và Mixed, hồ sơ và đăng ký. **Trọng tài** dùng mã do ban tổ chức cấp cho từng giải.
- Kiểm tra chia sẻ từ iPhone sang Safari, thông báo khi khóa máy, ngắt mạng, nhập điểm trên giải thử, xem LIVE qua Wi-Fi và 4G trước khi đưa vào vận hành.

## Phát triển và kiểm thử

- `npm ci` cài đúng phiên bản từ tệp khóa. `npm run cap:ios` dựng và đồng bộ bản iPhone rồi mở Xcode. Mỗi lần đổi mã giao diện, chạy lại `npm run ios:sync` trước khi nhấn **⌘R**. Dự án dùng Swift Package Manager.
- `npm run ios:check` dựng giao diện, đồng bộ tài nguyên và chạy bộ kiểm thử iOS. Chạy `npx playwright install webkit` rồi `GP_ENGINE=webkit node ios-client/smoke.mjs` để thử các luồng với dữ liệu mẫu tách khỏi dịch vụ thật.
- `npm run build` vẫn tạo bản web và PWA. `npm run ios:preview` chỉ mô phỏng bố cục. Với Android, tạo nền tảng bằng `npx cap add android` nếu chưa có rồi chạy `npm run cap:android`.
- Trước khi nộp duyệt, xác minh quyền sử dụng dữ liệu và ảnh VĐV, chính sách quyền riêng tư, hỗ trợ, quy trình xóa tài khoản nếu áp dụng, khai báo dữ liệu, ảnh chụp thật và quyền truy cập của người duyệt. Không lưu khóa ký vào Git.
