// Success counts per 20 balls. Columns run from 2.5 to 3.3 on the men's scale.
export const drills=[
 ['Giao bóng','Serve','Giao chéo sân vào nửa cuối ô giao bóng. Đổi bên sau 10 quả.',[8,10,11,12,14,15,17,18,19],'Nhắm cách vạch cuối sân một bước chân. Giữ nhịp vung đều rồi mới tăng lực.',[100,161,240,28]],
 ['Trả giao sâu','Return','Trả bóng vào một phần ba cuối sân đối diện rồi di chuyển lên lưới.',[7,9,10,12,14,15,16,18,19],'Tập bước lên ngay sau khi chạm bóng và dừng cân bằng trước cú đánh tiếp theo.',[251,163,111,22]],
 ['Đánh xuyên sân','Drive','Đánh bóng thấp qua lưới vào nửa sân đã chọn. Tập 10 quả mỗi bên.',[6,8,10,11,13,15,16,18,19],'Giảm lực còn khoảng 70%, ưu tiên bóng đi thấp và rơi đúng hướng.',[102,145,219,43]],
 ['Bỏ nhỏ bóng ba','Third shot drop','Từ cuối sân, đưa bóng lần ba rơi vào vùng kitchen đối diện, khu 2,13 m sát lưới.',[2,4,6,9,12,14,16,17,18],'Bắt đầu ở giữa sân. Mỗi khi thả được 3 bóng liên tiếp vào kitchen, lùi thêm một bước.',[228,162,123,71]],
 ['Đấu bóng ngắn','Dink','Đứng sát vạch kitchen, đánh bóng nảy chéo vào kitchen đối diện. Đổi bên sau 10 quả.',[6,8,10,12,14,16,17,18,19],'Giữ cổ tay ổn định, dùng vai nâng bóng nhẹ qua lưới. Tập 5 quả liên tục mỗi bên.',[109,115,234,73]],
 ['Hóa giải bóng ép','Reset','Đứng giữa sân, đỡ bóng bị ép vào chân sao cho bóng rơi vào kitchen bên kia.',[2,3,5,7,10,12,15,17,18],'Hạ trọng tâm, thả lỏng tay cầm vợt và đỡ bóng trước thân người.',[212,137,185,71]],
 ['Chặn bóng','Block volley','Tại vạch kitchen, chặn cú drive trước khi bóng nảy. Bóng phải qua lưới và rơi vào kitchen.',[4,6,8,10,12,14,16,18,19],'Nhờ partner drive vừa lực. Đặt vợt trước ngực, hấp thụ lực thay vì vung tay.',[139,115,140,69]],
 ['Phản công nhanh','Counter','Đón bóng nhanh ở tầm hông và phản công thấp vào nửa sân đã chọn.',[1,3,5,7,9,12,15,17,18],'Giữ vợt phía trước, đánh gọn rồi đưa vợt về tư thế sẵn sàng cho quả kế tiếp.',[214,115,238,38]],
 ['Tăng tốc','Speed up','Từ pha dink, chọn bóng thuận lợi để tăng tốc vào khoảng trống đã chọn. Chỉ tính bóng trong sân.',[1,2,4,6,9,12,15,17,18],'Tập chuỗi 3 quả dink rồi tăng tốc vào khoảng trống. Bỏ qua bóng quá thấp.',[112,115,117,34]]
]
// Deductions are expressed in tenths, like the technical rating.
export const preferences=[
 {label:'Trên 6.0',deduction:0},
 {label:'Từ 5.0 đến 6.0',deduction:2},
 {label:'Dưới 5.0',deduction:4},
 {label:'Giải nào duyệt là chơi',deduction:5}
]
export function rating(counts,gender,pvnaFinalist=false,match=null){
 if(!['nam','nu'].includes(gender)||counts.length!==drills.length||!drills.every((_,i)=>Number.isInteger(counts[i])&&counts[i]>=0&&counts[i]<=20))throw Error('Thiếu kết quả hợp lệ')
 const levels=drills.map((d,i)=>d[3].filter(n=>counts[i]>=n).length)
 const rank=Math.round(levels.reduce((sum,v)=>sum+v,0)/levels.length)
 const base=gender==='nu'?19:24
 const grade=n=>((base+Math.max(1,n))/10).toFixed(1)
 const label=n=>n===0?'Dưới '+grade(n):grade(n)+(n===9?'+':'')
 // Rank units are tenths on the same ladder for both gender scales.
 const division=gender==='nu'?'đôi nữ 5.0 PVNA':'nội dung 6.0 PVNA'
 let adjusted=rank
 if(match){
  if(![0,1,2,3].includes(match.errors)||![0,1].includes(match.frequency)||!Number.isInteger(match.preference)||!preferences[match.preference])throw Error('Thiếu câu trả lời thực chiến')
  adjusted=[9,8,6,Math.min(rank,5)][match.errors]
 }
 const needsFinal=adjusted>6
 const capped=needsFinal&&pvnaFinalist!==true
 const eligible=capped?5:adjusted
 const penalty=match ? (match.frequency===1?3:0)+preferences[match.preference].deduction : 0
 const score=penalty?(eligible===0?'Dưới ':'')+((base+Math.max(1,eligible)-penalty)/10).toFixed(1):label(eligible)
 return {levels,score,labels:levels.map(label),needsFinal,capped,division,afterThird:label(adjusted)}
}
