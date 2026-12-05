// Pure: Thai number words and the local parser (no server, no DB).
const assert = require('assert');
const { parseThaiNumber } = require('../../services/thaiNumbers');
const { localParse } = require('../../services/textExpenseParser');

let failed = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS: ${name}`); } catch (e) { failed++; console.log(`FAIL: ${name} (${e.message})`); }
}

const nums = { หนึ่งร้อยยี่สิบ: 120, ห้าสิบ: 50, สองร้อยห้าสิบ: 250, หนึ่งพันสองร้อยแปดสิบ: 1280, ร้อยนึง: 100, สองพัน: 2000, ยี่สิบเอ็ด: 21, สามหมื่น: 30000, สิบเอ็ด: 11, สิบ: 10, 'หนึ่ง ร้อย': 100, สองหมื่นห้าพัน: 25000, แสน: 100000, หนึ่งแสนสองหมื่น: 120000, เก้าสิบเก้า: 99, พันนึง: 1000, ร้อยเอ็ด: 101, หนึ่งร้อยเอ็ด: 101, พันเอ็ด: 1001, สองพันห้า: 2500, พันห้า: 1500, หมื่นสอง: 12000, สามหมื่นห้า: 35000 };
for (const [w, n] of Object.entries(nums)) check(`number ${w} = ${n}`, () => assert.strictEqual(parseThaiNumber(w), n));
for (const bad of ['', 'กาแฟ', 'สิบร้อย', 'ยี่', 'หนึ่งสอง', 'เอ็ด', 'ห้าล้าน', 'ร้อยห้า', 'หนึ่งร้อยห้า']) check(`not a number: "${bad}"`, () => assert.strictEqual(parseThaiNumber(bad), null));

const entries = [
  ['กาแฟ หนึ่งร้อยยี่สิบบาท', 120, 'กาแฟ'], ['ข้าวมันไก่ ห้าสิบบาท', 50, 'ข้าวมันไก่'], ['แท็กซี่ สองร้อยห้าสิบ', 250, 'แท็กซี่'],
  ['ค่าไฟ หนึ่งพันสองร้อยแปดสิบ', 1280, 'ค่าไฟ'], ['ชานมไข่มุก สี่สิบห้าบาท', 45, 'ชานมไข่มุก'], ['ซื้อหนังสือสามร้อยห้าสิบบาท', 350, 'ซื้อหนังสือ'],
  ['เติมน้ำมัน ห้าร้อยบาท', 500, 'เติมน้ำมัน'], ['ค่าข้าว ร้อยนึง', 100, 'ค่าข้าว'],
];
for (const [text, amount, description] of entries) {
  check(`localParse "${text}"`, () => { const r = localParse(text); assert(r, 'null'); assert.strictEqual(r.amount, amount); assert.strictEqual(r.description, description); assert.strictEqual(r.type, 'expense'); });
}
for (const t of ['กินข้าวกับพี่หนึ่ง', 'น้ำหก', 'ให้น้องแสน']) check(`name/word is not an amount: "${t}"`, () => assert.strictEqual(localParse(t), null));
check('glued with baht', () => { const r = localParse('กาแฟหกสิบบาท'); assert(r); assert.strictEqual(r.amount, 60); });
check('spaced no baht with unit', () => { const r = localParse('กาแฟ หกสิบ'); assert(r); assert.strictEqual(r.amount, 60); });
check('digits still work', () => { assert.strictEqual(localParse('กาแฟ 60').amount, 60); assert.strictEqual(localParse('60 coffee').description, 'coffee'); });
check('reminder phrase is not an entry', () => assert.strictEqual(localParse('พรุ่งนี้ เก้าโมง เตือนประชุม'), null));
check('only a number is not an entry', () => assert.strictEqual(localParse('หนึ่งร้อย'), null));
check('plain words are not an entry', () => assert.strictEqual(localParse('สวัสดีครับ'), null));
check('over the cap is rejected', () => assert.strictEqual(localParse('คอนโด ห้าล้านบาท'), null));
check('income word', () => assert.strictEqual(localParse('เงินเดือน สามหมื่นบาท').type, 'income'));

process.exit(failed ? 1 : 0);
