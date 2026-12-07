# Học Hoa ngữ Đài Loan — TOCFL A2

Ứng dụng web học từ vựng theo giáo trình, dùng dữ liệu được sao chép từ thư mục giáo trình gốc. Ứng dụng này hoàn toàn nằm riêng trong thư mục `chinese app copilot`.

## Chạy ứng dụng

1. Mở PowerShell trong thư mục này.
2. Chạy `py -m http.server 8000` (nếu máy không có lệnh `py`, thử `python -m http.server 8000`).
3. Mở `http://localhost:8000` trong Chrome hoặc Edge.
4. Dừng máy chủ bằng `Ctrl+C` trong cửa sổ PowerShell.

Mở `index.html` bằng `file://` chỉ dùng để xem thử; cài đặt PWA và học offline cần HTTPS hoặc `localhost`.

## Public và cài ứng dụng

Ứng dụng là website tĩnh, không cần máy chủ API hay cơ sở dữ liệu:

1. Tạo một repository GitHub public và đưa nội dung thư mục này vào nhánh `main`.
2. Trong repository, vào **Settings → Pages**, chọn **GitHub Actions** làm nguồn triển khai.
3. Workflow `.github/workflows/pages.yml` sẽ tự triển khai sau mỗi lần push. Địa chỉ thường có dạng `https://<tên-tài-khoản>.github.io/<tên-repository>/`.
4. Mở địa chỉ HTTPS trên điện thoại hoặc máy tính. Chrome/Edge có thể chọn **Cài ứng dụng**; trên iPhone/iPad mở bằng Safari, chọn **Chia sẻ → Thêm vào MH chính**.
5. Mở ứng dụng khi có mạng ít nhất một lần để tải bộ nhớ offline; sau đó có thể học khi mất mạng.

Website GitHub Pages là công khai; mã giao diện và dữ liệu được tải xuống trình duyệt nên không đặt mật khẩu hay thông tin riêng tư vào các file của app.

## Cách học

- Học ký tự và từ vựng theo thứ tự chương; thanh tiến độ tăng theo số câu đúng liên tiếp của từng mục. Chương kế tiếp chỉ mở khi **mọi ký tự và từ trong chương hiện tại đều đạt 3 câu đúng liên tiếp (100%)**.
- Có thể bấm vào bất kỳ chương nào đã mở trong danh sách hoặc chọn lại trong phần Luyện tập để ôn; màn hình hoàn thành cũng có nút ôn lại chương. Tiến độ mở khóa chương mới vẫn được giữ nguyên.
- Mục **Ứng dụng từ** có hội thoại, câu điền từ và đoạn đọc ngắn theo từng chương; trả lời ở đây không làm thay đổi tiến độ thuộc từ hoặc XP. Các câu bài tập được biên soạn mới theo chủ điểm và dạng luyện tập tham khảo từ workbook.
- Mặt trước câu hỏi là chữ Hán; sau khi chọn đáp án, ứng dụng hiện pinyin và nghĩa tiếng Việt.
- Trong mục **Luyện tập** và nút loa của **Từ điển**, ứng dụng tải âm thanh phát âm tiếng Trung từ Google Translate TTS; cần kết nối mạng. Nếu không tải được, ứng dụng thử dùng giọng Chinese (Traditional, Taiwan) đã cài trên thiết bị. Nội dung chữ Hán được gửi đến Google để tạo âm thanh.
- Bấm **Enter** để chuyển câu tiếp theo sau khi trả lời trong **Luyện tập** hoặc **Ứng dụng từ**.
- Flashcard dùng để làm quen và xem ví dụ; chỉ câu trả lời trong mục **Luyện tập** mới quyết định mức hoàn thành chương.
- Có từ điển cho các chương đã mở, phát âm bằng giọng tổng hợp của trình duyệt, bộ từ vựng bán dẫn/SPIL riêng, mục tiêu học hằng ngày, XP, chuỗi ngày và huy hiệu.
- Mục **Tiến độ → Sao lưu và khôi phục tiến độ** tải hoặc khôi phục file JSON để chuyển tiến độ thủ công giữa các thiết bị. Khi khôi phục, ứng dụng đọc lại dữ liệu từng mục đã thuộc và tự mở lại các chương liên tiếp đã hoàn thành; mục sai hoặc không thuộc bản dữ liệu hiện tại sẽ được bỏ qua thay vì làm hỏng toàn bộ file.
- Âm thanh báo câu đúng/sai có thể bật hoặc tắt ở thanh trên cùng.
- Tiến độ và chuỗi ngày lưu riêng trong bộ nhớ của trình duyệt trên thiết bị hiện tại; không có tài khoản, máy chủ lưu tiến độ hay đồng bộ tự động. Dùng file sao lưu để chuyển tiến độ giữa thiết bị.

## Nội dung

- `index.html`, `styles.css`, `app.js`: giao diện và logic ứng dụng.
- `data.js`: dữ liệu giáo trình, ví dụ từ vựng và bộ câu hỏi ứng dụng theo chương; không chỉnh sửa file trong thư mục dự án Gemini ban đầu.
