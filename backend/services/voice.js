// Muek's voice (MUEK_VOICE_AND_GUARDRAILS.md section 4): every message the bot
// writes, in Thai and English, from one place, so the tone is one person's
// and every string is testable (tests/api/voice.test.js).
//
// Persona: calm, brief, exact with numbers, warm without performing. Thai is
// polite everyday Thai with no ครับ/ค่ะ (decision D2), softened with นะ / ได้เลย
// / ไหม; English is sentence case, contractions, no exclamation marks. No
// emoji anywhere. Error and tip lines always carry an example to copy.
//
//   say('err.text', 'th')                    -> string
//   say('saved.context', 'en', { time: '08:42' })
//   langOf('กาแฟ 60') -> 'th'; langOf('coffee 60') -> 'en'

const THAI = /[฀-๿]/;
const langOf = (text) => (THAI.test(String(text || '')) ? 'th' : 'en');
const normLang = (lang) => (lang === 'en' ? 'en' : 'th');

const COPY = {
  // ---- Saving (1:1) ----
  'saved.context': { th: 'บันทึกแล้ว · {time}', en: 'Saved · {time}' },
  'saved.alt': { th: 'บันทึกแล้ว {title} {amount}', en: 'Saved {title} {amount}' },
  'saved.heard': { th: 'ได้ยินว่า “{heard}”', en: 'Heard “{heard}”' },
  'saved.budget': { th: '{spent} จาก {budget}', en: '{spent} of {budget}' },
  'saved.near': { th: '{pct}% ของ {budget} รอบนี้', en: '{pct}% of {budget} this cycle' },
  'saved.left': { th: 'เหลือ {left}', en: '{left} left' },
  'saved.over': { th: 'เกินงบ {over}', en: '{over} over' },
  'saved.receipt': { th: 'จากใบเสร็จ', en: 'From a receipt' },
  'saved.context.receipt': { th: 'ใบเสร็จ · {time}', en: 'Receipt · {time}' },
  'qr.undo': { th: 'ยกเลิก', en: 'Undo' },
  'qr.change_category': { th: 'เปลี่ยนหมวด', en: 'Change category' },
  'qr.edit': { th: 'แก้ไข', en: 'Edit' },
  'qr.open_budgets': { th: 'ดูงบ', en: 'Open budgets' },
  'qr.other': { th: 'อื่นๆ…', en: 'Other…' },
  'qr.try_again': { th: 'ลองใหม่', en: 'Try again' },
  'qr.type_instead': { th: 'พิมพ์แทน', en: 'Type it instead' },
  'qr.save': { th: 'บันทึก', en: 'Save' },
  'qr.cancel': { th: 'ไม่บันทึก', en: 'Cancel' },
  'qr.set_reminder': { th: 'ตั้งเตือน', en: 'Set reminder' },
  'undo.done': { th: 'ยกเลิกแล้ว: {title} {amount}', en: 'Undone: {title} {amount}' },
  'undo.gone': { th: 'รายการนี้ถูกลบหรือยกเลิกไปแล้ว', en: 'That entry is already gone.' },
  'category.changed': { th: 'ย้ายไปหมวด {category} แล้ว', en: 'Moved to {category}' },
  'ask.category': { th: 'หมวดไหนดี', en: 'Which category?' },
  'ask.category.sub': { th: '{title} {amount} · ยังไม่ได้บันทึก', en: '{title} {amount} · not saved yet' },
  'ask.confirm': { th: 'บันทึกรายการนี้ไหม', en: 'Save this one?' },
  'ask.confirm.big': { th: 'ยอดสูงกว่าปกติ เช็กก่อนบันทึกนะ', en: 'That’s a large amount, so check it before I save.' },
  'ask.confirm.date': { th: 'วันที่ไกลเกิน 7 วัน เช็กก่อนบันทึก', en: 'The date is over 7 days away. Check it before I save.' },
  'ask.expired': { th: 'รายการนี้หมดเวลาแล้ว ส่งมาใหม่ได้เลย เช่น “กาแฟ 60”', en: 'That one timed out. Send it again, like “coffee 60”.' },
  'cancelled': { th: 'ไม่บันทึกแล้ว', en: 'Okay, not saved.' },
  'dup.receipt': { th: 'ใบเสร็จนี้บันทึกไว้แล้ว', en: 'That receipt is already saved.' },
  'no.category': { th: 'ยังไม่มีหมวดให้บันทึก เปิด Muek แล้วเพิ่มหมวดก่อนนะ', en: 'There’s no category to file this under yet. Open Muek and add one first.' },
  'category.gone': { th: 'หมวดนี้ถูกลบไปแล้ว ส่งมาใหม่อีกครั้งนะ เช่น “กาแฟ 60”', en: 'That category no longer exists. Send it again, like “coffee 60”.' },

  // ---- Couldn't read it ----
  'err.text': { th: 'ยังไม่เข้าใจข้อความนี้ ถ้าเป็นค่าใช้จ่าย พิมพ์ชื่อกับจำนวนเงิน เช่น “กาแฟ 60” หรือพิมพ์ “สรุป” เพื่อดูยอดรอบนี้', en: 'I couldn’t find an expense in that. Type a name and an amount, like “coffee 60”, or “summary” for this cycle.' },
  'err.photo.title': { th: 'อ่านรูปนี้ไม่ออก', en: 'Couldn’t read that photo' },
  'err.photo': { th: 'ไม่เห็นยอดในรูป ถ่ายใหม่ที่สว่างๆ หรือพิมพ์ เช่น “บิ๊กซี 864”', en: 'I couldn’t see a total. Retake it in better light, or type it, like “Big C 864”.' },
  'err.voice.title': { th: 'ฟังไม่ชัด', en: 'Couldn’t make that out' },
  'err.voice': { th: 'ลองพูดใหม่ เช่น “กาแฟ 60 บาท” หรือพิมพ์มาแทนก็ได้', en: 'Try again, like “coffee 60 baht”, or type it.' },
  'err.voice.long': { th: 'ข้อความเสียงยาวเกินไป พูดให้สั้นกว่า 1 นาที เช่น “กาแฟ 60 บาท”', en: 'That voice message is too long. Keep it under a minute, like “coffee 60 baht”.' },
  'notsaved.context': { th: 'ยังไม่ได้บันทึก · {time}', en: 'Not saved · {time}' },
  'rate.limited': { th: 'ส่งมาเยอะมากในช่วงนี้ รอสักครู่แล้วลองใหม่นะ', en: 'You’re sending a lot right now. Wait a few minutes and try again.' },
  'ai.off': { th: 'ตอนนี้อ่านรูปและเสียงไม่ได้ชั่วคราว พิมพ์มาแทนได้เลย เช่น “กาแฟ 60”', en: 'I can’t read photos or voice right now. Type it instead, like “coffee 60”.' },

  // ---- Guardrails ----
  'guard.secret': { th: 'ไม่ต้องส่งรหัสให้ Muek นะ Muek ไม่เคยขอรหัส OTP หรือ PIN', en: 'Don’t send me codes. Muek never asks for an OTP or PIN.' },
  'guard.crisis': { th: 'ขอบคุณที่บอกนะ ถ้ารู้สึกไม่ไหว โทรสายด่วนสุขภาพจิต 1323 ได้ตลอด 24 ชั่วโมง หรือคุยกับคนที่ไว้ใจ', en: 'Thank you for telling me. If it feels like too much, call the mental health hotline 1323, any time, or talk to someone you trust.' },
  'guard.stress': { th: 'ฟังดูหนักอยู่นะ ถ้าอยากดู พิมพ์ “สรุป” จะเห็นว่าเงินรอบนี้ไปทางไหนบ้าง', en: 'That sounds hard. If it helps, type “summary” to see where this cycle’s money went.' },
  'guard.invest': { th: 'แนะนำหุ้นหรือการลงทุนไม่ได้ แต่ดูพอร์ตกับผลตอบแทนของตัวเองได้ในแท็บ Wealth', en: 'I can’t give investment advice, but you can see your own portfolio and returns in the Wealth tab.' },
  'guard.gamble': { th: 'เรื่องนี้ Muek แนะนำไม่ได้ ถ้าซื้อแล้วอยากจด พิมพ์ได้เลย เช่น “ลอตเตอรี่ 80”', en: 'I can’t advise on that. If you bought one and want to log it, type it, like “lottery 80”.' },
  'guard.advice': { th: 'เรื่องนี้ Muek แนะนำไม่ได้ ดูตัวเลขของตัวเองได้ในแอป เช่นภาษีประมาณการในแท็บ Wealth', en: 'I can’t advise on that. You can see your own figures in the app, like the tax estimate in Wealth.' },
  'offtopic': { th: 'อันนี้ Muek ช่วยไม่ได้ Muek ช่วยเรื่องเงินกับการเตือนความจำ เช่น “กาแฟ 60” หรือ “พรุ่งนี้ 9 โมง เตือนประชุม”', en: 'That’s outside what I can do. I help with money and reminders, like “coffee 60” or “remind me tomorrow 9am meeting”.' },
  'hello': { th: 'Muek ช่วยจดรายจ่ายกับเตือนความจำ ลองพิมพ์ “กาแฟ 60” หรือ “พรุ่งนี้ 9 โมง เตือนประชุม”', en: 'I log spending and set reminders. Try “coffee 60” or “remind me tomorrow 9am meeting”.' },

  // ---- Welcome and summary ----
  'welcome.title': { th: 'หวัดดี {name} · Muek เอง', en: 'Hi {name}, I’m Muek' },
  'welcome.title.noname': { th: 'หวัดดี Muek เอง', en: 'Hi, I’m Muek' },
  'welcome.line': { th: 'พิมพ์สิ่งที่จ่าย เช่น “กาแฟ 60” หรือส่งต่อข้อความไหนก็ได้มาให้ Muek', en: 'Type what you spent, like “coffee 60”, or forward any message to Muek' },
  'welcome.open': { th: 'เปิด Muek', en: 'Open Muek' },
  'welcome.example': { th: 'กาแฟ 60', en: 'coffee 60' },
  'summary.title': { th: 'ใช้ไป {spent}', en: '{spent} spent' },
  'summary.context': { th: 'รอบนี้ · {range}', en: 'This cycle · {range}' },
  'summary.income': { th: 'รายรับ', en: 'Income' },
  'summary.budgets': { th: 'งบ', en: 'Budgets' },
  'summary.left': { th: 'เหลือใช้', en: 'Left to spend' },
  'summary.bills': { th: 'บิลใน 7 วัน', en: 'Bills in 7 days' },
  'summary.open': { th: 'เปิดการเงิน', en: 'Open Financial' },
  'summary.none': { th: 'ไม่มีงบ', en: 'No budget set' },

  // ---- Reminders ----
  'rem.context': { th: 'เตือน · {time}', en: 'Reminder · {time}' },
  'rem.followup': { th: 'ยังไม่ได้กดเสร็จ: {title} · จะเตือนอีกครั้งตอน {next}', en: 'Still open: {title} · next reminder at {next}' },
  'rem.last': { th: 'เตือนครั้งสุดท้าย: {title} · หลังจากนี้จะไม่เตือนแล้ว', en: 'Last reminder: {title} · I won’t remind you again' },

  'rem.push': { th: 'เตือน: {title}', en: 'Reminder: {title}' },
  'rem.ask.timed': { th: 'ตั้งเตือนนี้ไหม', en: 'Set this reminder?' },
  'rem.ask.todo': { th: 'เพิ่มในรายการที่ต้องทำไหม', en: 'Add this to your to-do list?' },
  'rem.row.heard': { th: 'ได้ยินว่า', en: 'Heard' },
  'rem.row.remind': { th: 'เตือน', en: 'Remind' },
  'rem.row.when': { th: 'เมื่อไร', en: 'When' },
  'rem.row.repeat': { th: 'ซ้ำ', en: 'Repeat' },
  'rem.row.level': { th: 'ระดับ', en: 'Level' },
  'rem.notime': { th: 'ไม่มีเวลา', en: 'No time' },
  'rem.level.1': { th: 'สำคัญ', en: 'Important' },
  'rem.level.2': { th: 'ด่วน', en: 'Urgent' },
  'rem.event': { th: 'กำลังจะถึง: {title} · {when}', en: 'Coming up: {title} · {when}' },
  'rem.context.event': { th: 'กำหนดการ', en: 'Event' },
  'rem.set': { th: 'ตั้งเตือนแล้ว: {title}', en: 'Reminder set: {title}' },
  'rem.set.todo': { th: 'ไม่มีเวลา (อยู่ในรายการที่ต้องทำ)', en: 'no time (on your to-do list)' },
  'rem.retry': { th: 'ตั้งเตือนไม่ได้ ส่งมาใหม่พร้อมเวลาใหม่นะ เช่น “พรุ่งนี้ 9 โมง เตือนประชุม”', en: 'I couldn’t set that. Send it again with a new time, like “remind me tomorrow 9am meeting”.' },
  'rem.deleted': { th: 'การเตือนนี้ถูกลบไปแล้ว', en: 'That reminder was deleted.' },
  'rem.notyours': { th: 'เฉพาะคนที่ถูกเตือนเท่านั้นที่กดได้', en: 'Only the people this reminder is for can do that.' },
  'rem.cancel.notyours': { th: 'เฉพาะคนที่ตั้งเตือนนี้ที่ยกเลิกได้', en: 'Only the person who set this reminder can cancel it.' },
  'rem.cancelled': { th: 'ยกเลิกแล้ว: {title}', en: 'Cancelled: {title}' },
  'rem.already': { th: '“{title}” เสร็จไปแล้ว', en: '“{title}” is already done.' },
  'rem.done': { th: 'เสร็จแล้ว: {title}', en: 'Done: {title}' },
  'rem.next': { th: 'ครั้งต่อไป {when}', en: 'Next: {when}' },
  'rem.stopped': { th: 'โอเค จะไม่เตือน “{title}” รอบนี้แล้ว', en: 'Okay, no more reminders for “{title}” this time.' },
  'rem.snoozed': { th: 'โอเค จะเตือนอีกครั้ง {when}', en: 'Okay, I’ll remind you again {when}.' },
  'rem.ok': { th: 'โอเค', en: 'Okay.' },
  'rem.group.when': { th: 'บอกเวลาด้วย เช่น “เตือน พรุ่งนี้ 9 โมง ประชุม @Ann”', en: 'Tell me when, like “remind tomorrow 9am meeting @Ann”.' },
  'rem.group.for': { th: 'สำหรับ {n} คนที่แท็ก', en: 'For {n} tagged' },
  'rem.list.none': { th: 'ยังไม่มีอะไรต้องเตือน ลองพิมพ์ “พรุ่งนี้ 9 โมง เตือนประชุม”', en: 'Nothing to remind you about. Try “remind me tomorrow 9am meeting”.' },
  'rem.list.heading': { th: 'ที่กำลังจะถึง', en: 'Coming up' },
  'rem.list.group': { th: 'การเตือนในกลุ่มนี้', en: 'Reminders in this group' },
  'rem.list.todo': { th: 'ต้องทำ', en: 'To-do' },
  'rem.list.overdue': { th: 'เลยเวลา', en: 'overdue' },
  'rem.group.none': { th: 'ยังไม่มีการเตือนในกลุ่มนี้ ลองพิมพ์ “เตือน พรุ่งนี้ 9 โมง ประชุม”', en: 'No reminders in this group yet. Try “remind tomorrow 9am meeting”.' },
  'today.none': { th: 'วันนี้ว่าง ไม่มีการเตือน นัด หรืองานค้าง ตั้งได้เลย เช่น “พรุ่งนี้ 9 โมง เตือนประชุม”', en: 'Nothing on today: no reminders, events or open to-dos. Set one, like “remind me tomorrow 9am meeting”.' },
  'note.saved': { th: 'จดไว้แล้ว ดูได้ในหน้างานในแอป', en: 'Noted. You can find it under Tasks in the app.' },
  'qr.done': { th: 'เสร็จแล้ว', en: 'Done' },
  'qr.snooze': { th: 'เลื่อน {min} นาที', en: 'Snooze {min} min' },
  'qr.stop': { th: 'ไม่ต้องเตือนแล้ว', en: 'Stop reminding' },
  'qr.cancel_short': { th: 'ยกเลิก', en: 'Cancel' },
  'qr.cancel_reminder': { th: 'ยกเลิกเตือน', en: 'Cancel reminder' },
  'qr.camera': { th: 'กล้อง', en: 'Camera' },
  'qr.photos': { th: 'รูปภาพ', en: 'Photos' },
  'menu.scan': { th: 'ส่งรูปใบเสร็จหรือสลิปมาได้เลย', en: 'Send a photo of your receipt or slip.' },

  // ---- Briefing and report (chat text) ----
  'brief.hello': { th: 'อรุณสวัสดิ์ {date}', en: 'Good morning. {date}' },
  'brief.today': { th: 'วันนี้', en: 'Today' },
  'brief.allday': { th: 'ทั้งวัน', en: 'All day' },
  'brief.bills': { th: 'บิลครบกำหนดวันนี้', en: 'Bills due today' },
  'brief.card.bills': { th: 'บิลวันนี้', en: 'Bills today' },
  'brief.open': { th: 'ยังค้างอยู่', en: 'Still open' },
  'brief.todo': { th: 'ต้องทำ ({n})', en: 'To-do ({n})' },
  'brief.card.hello': { th: 'อรุณสวัสดิ์ · {date}', en: 'Good morning · {date}' },
  'brief.card.title': { th: 'วันนี้ {n} รายการ', en: '{n} today' },
  'brief.card.more': { th: 'อีก {n}', en: '+{n} more' },
  'brief.card.todos': { th: 'สิ่งที่ต้องทำ', en: 'To-dos' },
  'brief.more': { th: 'และอีก {n}', en: 'and {n} more' },
  'brief.calendar': { th: 'ปฏิทิน', en: 'calendar' },
  'report.empty': { th: '{label}: ไม่มีรายการในช่วงนั้น', en: '{label}: nothing was logged in that period.' },
  'report.totals': { th: 'รายรับ {income} · ใช้ไป {spent} · {verb} {net}', en: 'Income {income} · Spent {spent} · {verb} {net}' },
  'report.saved': { th: 'เหลือเก็บ', en: 'Saved' },
  'report.over': { th: 'ใช้เกิน', en: 'Over by' },
  'report.up': { th: 'ใช้จ่ายเพิ่มขึ้น {pct}% จากรอบก่อน', en: 'Spending up {pct}% on the period before.' },
  'report.down': { th: 'ใช้จ่ายลดลง {pct}% จากรอบก่อน', en: 'Spending down {pct}% on the period before.' },
  'report.card.over': { th: 'เกิน {over}', en: 'Over by {over}' },
  'report.card.of': { th: '{spent} จาก {budget}', en: '{spent} of {budget}' },
  'report.where': { th: 'เงินไปไหน', en: 'Where it went' },
  'report.ofbudget': { th: '{pct}% ของงบ', en: '{pct}% of budget' },
  'report.overbudget': { th: 'เกินงบ: {list}', en: 'Over budget: {list}' },

  // ---- Pushes ----
  'nudge.title': { th: 'บันทึกค่าใช้จ่ายวันนี้ไหม', en: 'Add today’s spending?' },
  'nudge.line': { th: 'แตะรายการที่ใช้บ่อย หรือพิมพ์มาเลย', en: 'Tap one you use often, or just type it' },
  'nudge.nothing': { th: 'วันนี้ไม่มี', en: 'Nothing today' },
  'nudge.nothing.ack': { th: 'รับทราบ วันนี้ไม่มีรายจ่าย', en: 'Got it, nothing today.' },
  'digest.title': { th: 'วันนี้ใช้ไป {spent}', en: 'You spent {spent}' },
  'digest.context': { th: 'สรุปวันนี้ · {date}', en: 'Today · {date}' },
  'digest.left': { th: 'เหลือใช้ {left} ในรอบนี้', en: '{left} left to spend this cycle' },
  'digest.open': { th: 'ดูประวัติ', en: 'Open history' },
  'tip.repeat': { th: '{name} มีอะไรที่จ่ายทุกเดือนไหม บอกครั้งเดียวพอ เช่น “ทุกวันที่ 5 จ่ายค่าบัตร 3,000” แล้ว Muek จะเตือนให้ทุกเดือน', en: '{name}, anything you pay every month? Say it once, like “card bill 3,000 every 5th”, and Muek will remind you each month.' },
  'tip.receipt': { th: '{name} ส่งรูปใบเสร็จมาได้เลย Muek จะอ่านยอดแล้วบันทึกให้ ถ้าอ่านไม่ออกพิมพ์แทนได้ เช่น “บิ๊กซี 864”', en: '{name}, send a photo of a receipt and Muek saves the total. If it can’t read it, type it, like “Big C 864”.' },
  'tip.group': { th: 'ชวน Muek เข้ากลุ่มเพื่อนหรือกลุ่มงานได้ พิมพ์ “+ข้าว 600” แล้ว Muek จะหารและตามเก็บเงินให้', en: 'Add Muek to a friends or work group. Send “+dinner 600” and Muek splits it and tracks who paid.' },
  'logged.context': { th: 'บันทึกให้ · {time}', en: 'Logged · {time}' },
  'logged.monthly': { th: 'รายเดือน', en: 'monthly' },
  'qr.stop_repeating': { th: 'หยุดบันทึกซ้ำ', en: 'Stop repeating' },
  'billdue.today': { th: 'ครบกำหนดวันนี้', en: 'Due today' },
  'billdue.window': { th: 'ช่วงจ่าย {window}', en: 'Pay window {window}' },
  'billdue.overdue': { th: 'เลยกำหนด {days} วัน', en: 'Overdue {days} days' },
  'billdue.overdue1': { th: 'เลยกำหนด 1 วัน', en: 'Overdue 1 day' },
  'qr.mark_paid': { th: 'จ่ายแล้ว', en: 'Mark paid' },
  'qr.remind_tomorrow': { th: 'เตือนพรุ่งนี้', en: 'Remind tomorrow' },
  'billdue.paid': { th: 'บันทึกว่าจ่าย {title} แล้ว', en: 'Marked {title} paid' },
  'billdue.later': { th: 'จะเตือนอีกครั้งพรุ่งนี้', en: 'I’ll remind you tomorrow.' },
  'event.title': { th: '{name} · ใช้ไป {pct}%', en: '{name} · {pct}% used' },
  'event.used': { th: '{name} · ใช้ครบงบแล้ว', en: '{name} · budget used up' },
  'budget.title': { th: 'งบ{category} · ใช้ไป {pct}%', en: '{category} budget · {pct}% used' },
  'goal.progress': { th: '{saved} จาก {target}', en: '{saved} of {target}' },
  'goal.title': { th: 'เก็บ {amount} สำหรับ{name}', en: 'Put aside {amount} for {name}' },
  'qr.added_it': { th: 'เก็บแล้ว', en: 'Added it' },
  'qr.skip_month': { th: 'ข้ามเดือนนี้', en: 'Skip this month' },
  'goal.added': { th: 'เพิ่ม {amount} ใน {name} แล้ว', en: 'Added {amount} to {name}' },
  'goal.skipped': { th: 'ข้ามเดือนนี้แล้ว', en: 'Skipped this month.' },
  'qr.open_today': { th: 'เปิดวันนี้', en: 'Open today' },
  'qr.add_reminder': { th: 'เพิ่มเตือน', en: 'Add reminder' },
  'qr.open_history': { th: 'ดูประวัติ', en: 'Open history' },

  // ---- Forward to Muek ----
  'fwd.title': { th: 'เจอในข้อความนี้', en: 'Found in this message' },
  'fwd.context': { th: 'ข้อความที่ส่งต่อ · ยังไม่ได้บันทึก', en: 'Forwarded · not saved yet' },
  'fwd.context.image': { th: 'ภาพแชท · ยังไม่ได้บันทึก', en: 'Chat screenshot · not saved yet' },
  'fwd.they_owe': { th: '{name} ติดคุณ', en: '{name} owes you' },
  'fwd.i_owe': { th: 'คุณติด {name}', en: 'You owe {name}' },
  'fwd.todo': { th: 'ต้องทำ', en: 'To-do' },
  'fwd.spent': { th: 'รายจ่าย', en: 'Spent' },
  'fwd.type.payback': { th: 'คืนเงิน', en: 'Payback' },
  'fwd.type.expense': { th: 'รายจ่าย', en: 'Expense' },
  'fwd.type.todo': { th: 'สิ่งที่ต้องทำ', en: 'To-do' },
  'fwd.sub': { th: 'บันทึกไว้ หรือให้ Muek เตือน', en: 'Save them, or have Muek remind you' },
  'fwd.none': { th: 'ไม่เจอรายจ่าย เงินที่ติดกัน หรือสิ่งที่ต้องทำในข้อความนี้ ลองส่งแบบนี้ เช่น “Ann: ข้าวเที่ยง 450 โอนคืนด้วยนะ”', en: 'I didn’t find spending, a payback or a to-do in that. Forward something like “Ann: lunch 450, pay me back”.' },
  'fwd.saved': { th: 'บันทึกแล้ว: {list}', en: 'Saved: {list}' },
  'fwd.saved.remind': { th: 'บันทึกแล้ว และจะเตือน: {list}', en: 'Saved, with a reminder: {list}' },
  'fwd.partial': { th: 'บางรายการบันทึกไม่ได้ ลองเพิ่มในแอปนะ', en: 'Some of it couldn’t be saved. Add it in the app.' },
  'qr.remind': { th: 'เตือนด้วย', en: 'Remind me' },
  'qr.ignore': { th: 'ไม่ต้อง', en: 'Ignore' },

  // ---- Groups ----
  'group.unknown': { th: 'Muek ยังไม่รู้จัก {names} ให้เขาพิมพ์อะไรก็ได้ในกลุ่มนี้หนึ่งครั้ง (หรือ “join”) แล้วส่งใหม่', en: 'I don’t know {names} yet. Ask them to send any message here (or “join”), then log it again.' },
  'group.square': { th: 'ไม่มีบิลค้างในกลุ่มนี้ ทุกคนจ่ายครบแล้ว', en: 'No unpaid bills here. Everyone is square.' },
  'group.undo.nothing': { th: 'ไม่มีบิลที่คุณเปิดไว้ใน 7 วันที่ผ่านมาให้ยกเลิก', en: 'You have no open bill from the last 7 days to cancel.' },
  'group.howpay': { th: 'แตะ จ่าย ในการ์ดบิล (หรือพิมพ์ “bills”) โอนเงิน แล้วส่งสลิปในแอป คนที่จ่ายแทนจะยืนยัน แล้ว Muek จะแจ้งในกลุ่ม', en: 'Tap Pay on the bill card (or send “bills”), transfer, then send your slip in the app. The person who paid confirms it and I post it here.' },
  'group.members': { th: 'สมาชิก ({n}): {names}', en: 'Members ({n}): {names}' },
  'group.member': { th: 'สมาชิก {id}', en: 'Member {id}' },
  'group.joined.me': { th: '{name} เข้าร่วมแล้ว บิลใหม่ในกลุ่มนี้จะรวม{name}ด้วย', en: '{name} joined. New bills here will include you.' },
  'group.you': { th: 'คุณ', en: 'You' },
  'group.joined.title': { th: 'Muek มาแล้ว', en: 'Muek is here' },
  'group.joined.line': { th: 'จ่ายแทนทุกคน? ส่ง “+ข้าว 600”', en: 'Paid for everyone? Send “+dinner 600”' },
  'group.joined.how': { th: 'ใช้งานยังไง', en: 'How it works' },
  'group.digest.tag': { th: '{tags} ยังมีบิลค้างในกลุ่มนี้', en: '{tags} you still owe on a bill here' },
  'group.newbill.tag': { th: '{tags} ส่วนของคุณใน {title} อยู่ในการ์ดด้านบน', en: '{tags} your share of {title} is in the card above' },
  'group.progress': { th: 'จ่ายแล้ว {paid} จาก {total} (ไม่นับ {name})', en: '{paid} of {total} paid (not counting {name})' },
  'slip.rejected.line': { th: 'เช็กยอดในสลิป แล้วส่งใหม่', en: 'Check the amount on the slip, then send it again.' },
  'group.cancel.pays': { th: '{host} คืน {name} {amount}', en: '{host} pays {name} back {amount}' },
  'group.more': { th: 'และอีก {n} คน', en: 'and {n} more' },
  'group.no_amount': { th: 'ใส่จำนวนเงินด้วย เช่น “+ข้าว 600”', en: 'Add an amount, like “+dinner 600”' },
  'group.nobody': { th: 'ยังไม่มีใครในกลุ่มที่ Muek รู้จัก ให้ทุกคนพิมพ์อะไรก็ได้หนึ่งครั้งก่อน แล้วส่ง “+ข้าว 600” ใหม่', en: 'I don’t know anyone here yet. Ask everyone to send any message once, then send “+dinner 600” again.' },
  'group.undo.none': { th: '{title} {amount} ยกเลิกแล้ว ไม่มีใครต้องจ่ายแล้ว', en: '{title} {amount} cancelled. Nobody owes for it now.' },
  'group.paid': { th: '{name} จ่าย{title} {amount} แล้ว · ครบ {paid} จาก {total} คน', en: '{name} paid {amount} for {title} · {paid} of {total} paid' },

  // Bot language setting
  'lang.title': { th: 'ภาษาที่ Muek ตอบ', en: 'Bot language' },
  'lang.context': { th: 'ตั้งค่า', en: 'Setting' },
  'lang.sub': { th: 'เลือกภาษาที่ Muek ใช้ตอบในแชทนี้', en: 'Pick the language Muek answers in' },
  'lang.opt.en': { th: 'English', en: 'English' },
  'lang.opt.th': { th: 'ไทย', en: 'ไทย' },
  'lang.opt.auto': { th: 'ตามภาษาที่พิมพ์', en: 'Match my messages' },
  'lang.set.en': { th: 'Muek จะตอบเป็นภาษาอังกฤษ', en: 'Muek will answer in English' },
  'lang.set.th': { th: 'Muek จะตอบเป็นภาษาไทย', en: 'Muek will answer in Thai' },
  'lang.set.auto': { th: 'Muek จะตอบตามภาษาที่คุณพิมพ์', en: 'Muek will answer in the language you write in' },
  'lang.migration': { th: 'ยังตั้งค่าภาษาไม่ได้ในตอนนี้ ลองใหม่ภายหลัง', en: 'Language setting isn’t available yet. Try again later.' },
};

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined || vars[k] === null ? '' : String(vars[k])));
}

function say(key, lang, vars = {}) {
  const entry = COPY[key];
  if (!entry) throw new Error(`voice: unknown copy key ${key}`);
  return fill(entry[normLang(lang)], vars).replace(/\s{2,}/g, ' ').trim();
}

// Amount as ฿1,240 (two decimals only when needed), U+2212 for negatives.
function baht(value) {
  const v = Number(value) || 0;
  const cents = Math.round(Math.abs(v) * 100);
  const digits = cents % 100 === 0 ? 0 : 2;
  const body = (cents / 100).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${v < 0 ? '−' : ''}฿${body}`;
}

module.exports = { say, langOf, normLang, baht, COPY };
