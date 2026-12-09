# FD-S18 — Final Business Rules Specification

**Document Type:** Business Rules Specification\
**Project:** American Commercial Transport (Thailand)\
**Feature:** Partial Actual Booking Cancellation / Quantity Reduction\
**Decision Reference:** FD-S18\
**Status:** CLOSED. The user approved BR-01 through BR-22 and Decisions A–D on 8 December 2026.\
**Scope:** Business Rule Discovery\
**Date:** 8 December 2026

**Approved rule set:** BR-01 to BR-22 are approved as one business-rule set. A missing separate Decision ID does not leave a rule unapproved.\
**Decision A:** Approved on 8 December 2026. It clarifies quantity match inside that set.\
**Decisions B, C, and D:** Approved on 8 December 2026. They clarify status, the FD-S17 boundary, and allocation wording inside that set.\
**FD-S18:** CLOSED by user approval on 8 December 2026. This record does not start technical design or implementation.

---

## 1. Purpose

เอกสารนี้กำหนด Business Rules สำหรับการลดจำนวน Actual Booking (FD-S18) โดยอนุญาตให้ผู้ใช้งานลดจำนวน Actual Booking ที่มีอยู่ โดยคืนจำนวน Allocation ที่ลดลงกลับไปยัง Available ของ Monthly Pool

กรณีลดจำนวนเหลือ 0 ระบบจะเข้าสู่กระบวนการยกเลิก Actual Booking รายการนั้น

วัตถุประสงค์หลัก:

- รองรับการลดจำนวน Actual Booking โดยไม่ต้องยกเลิกรายการทั้งหมด
- คืน Spare Space ที่ไม่ได้ใช้งานกลับเข้า Available
- รักษาความสัมพันธ์ระหว่าง Actual Booking และ Allocation
- ป้องกันการคืน Space ซ้ำหรือการแก้ไขด้วยข้อมูลเก่า
- เก็บประวัติการลดจำนวนเพื่อตรวจสอบย้อนหลัง
- จำกัดผลกระทบเฉพาะ Actual Booking ที่ผู้ใช้งานเลือก

## 2. Scope

### 2.1 In Scope

1. ลดจำนวน Actual Booking
2. คืนจำนวน Allocation ที่ลดลงกลับเข้า Available
3. การลดจำนวนเริ่มจาก Actual Booking และ Allocation ที่จำนวนตรงกัน ไม่รองรับจำนวนที่ไม่ตรงกัน และไม่เพิ่ม Partial Release เพื่อสร้างสถานะนั้น
4. ลดจำนวน Actual Booking เหลือ 0 และยกเลิกรายการ
5. Reduction Reason และ Cancellation Reason
6. Role-based access
7. Concurrent update protection
8. Idempotency
9. Atomic operation
10. Reduction History
11. การแสดงผลหลังลดจำนวนสำเร็จ

ขอบเขตรายการที่ 3 บันทึก Decision A เมื่อ 8 December 2026 เจตนาเดิมของการไม่คืนจำนวนซ้ำยังอยู่ที่ BR-05

### 2.2 Out of Scope

- เพิ่มจำนวน Actual Booking ผ่าน FD-S18
- สร้าง Allocation ใหม่
- เปลี่ยนหรือย้าย Allocation ไปยัง Actual Booking อื่น
- Unlink หรือ Replace Allocation
- Cascade Cancellation ไปยัง Actual Booking อื่น
- Cascade Cancellation ไปยัง Spare Booking หลัก
- การแก้ไขประวัติย้อนหลัง
- การเปลี่ยน Permission Registry หรือเพิ่ม Permission Key ใหม่
- การเปลี่ยนแปลง Business Rules ของ Full Cancellation ที่ไม่เกี่ยวข้องกับ FD-S18

## 3. Business Definitions

| Term | Definition |
|---|---|
| Actual Booking | รายการ Booking ที่ใช้ยืนยันการใช้ Spare Space |
| Allocation | จำนวน Space ที่เชื่อมกับ Actual Booking |
| Available | จำนวน Space ที่ยังสามารถนำไปใช้งานได้ใน Monthly Pool |
| Previous Quantity | จำนวน Actual Booking ก่อนลด |
| New Quantity | จำนวน Actual Booking หลังลด |
| Remaining Allocation | จำนวนบน Allocation ที่สถานะยังเป็น `confirmed` |
| Returned Quantity | จำนวนที่คืนเข้า Available ในเหตุการณ์ลดจำนวนครั้งนั้น สูตรคือ Previous Quantity − New Quantity คำนี้ไม่ใช่สถานะ Allocation |
| `confirmed` | Allocation Status เมื่อ New Quantity มากกว่า 0 |
| `released` | Allocation Status หลัง Release ครบ เมื่อ New Quantity เท่ากับ 0 หรือเมื่อ Allocation ถูก Release ครบก่อนเริ่ม FD-S18 คำนี้ไม่ใช่ชื่อของ Returned Quantity |
| Reduction Reason | เหตุผลในการลดจำนวน |
| Cancellation Reason | เหตุผลในการยกเลิก Actual Booking |
| Reduction History | ประวัติการลดจำนวน Actual Booking |

## 4. Business Rules

### BR-01 — Return Reduced Quantity to Available

เมื่อผู้ใช้งานลดจำนวน Actual Booking ระบบต้องคืนจำนวนที่ลดลงจาก Allocation กลับเข้า Available ของ Monthly Pool

Allocation เดิมยังคงอยู่ และปรับจำนวนให้เหลือเท่ากับจำนวน Actual Booking ใหม่

Decision D, 8 December 2026: เมื่อ New Quantity มากกว่า 0 Allocation คงสถานะ `confirmed` Container Type, Allocation ID และความสัมพันธ์กับ Actual Booking ไม่เปลี่ยน จำนวนที่คืนเข้า Available เรียกว่า Returned Quantity

ตัวอย่าง:

- Previous Actual Booking Quantity: 10
- Previous Allocation Remaining: 10
- New Actual Booking Quantity: 6
- Returned Quantity: 4
- New Allocation Remaining: 6
- Allocation Status: `confirmed`

### BR-02 — Reduction Only

FD-S18 รองรับเฉพาะการลดจำนวนเท่านั้น

- New Quantity ต้องน้อยกว่า Previous Quantity
- ไม่อนุญาตให้เพิ่มจำนวนผ่าน FD-S18
- การเพิ่มจำนวนต้องใช้กระบวนการอื่น

### BR-03 — Zero Quantity

อนุญาตให้ลดจำนวน Actual Booking เหลือ 0 ได้

เมื่อผู้ใช้เลือกจำนวน 0 ระบบต้องแจ้งเตือนว่าการดำเนินการนี้จะทำให้ Actual Booking ถูกยกเลิก และต้องขอการยืนยันก่อนดำเนินการ

หากผู้ใช้ไม่ยืนยัน ต้องไม่มีการเปลี่ยนแปลง Actual Booking, Allocation, Available หรือ Reduction History

Decision B, 8 December 2026 ยืนยันคำเตือน การยืนยัน และผลเมื่อไม่ยืนยัน ข้อความนี้อยู่ในชุด BR-01 ถึง BR-22 ที่อนุมัติแล้ว

### BR-04 — Cancellation Reason

เมื่อผู้ใช้ยืนยันการลดจำนวนเหลือ 0:

- ต้องกรอก Cancellation Reason
- ห้ามยืนยันการยกเลิกหากไม่มีเหตุผล
- ใช้หลักเกณฑ์การบังคับกรอกเหตุผลเช่นเดียวกับ Full Cancellation ปัจจุบัน
- Decision B, 8 December 2026: ใช้ Cancellation Reason เท่านั้น ไม่ต้องกรอก Reduction Reason เพิ่ม

### BR-05 — Matched Quantity, No Double Return

FD-S18 เริ่มได้เมื่อจำนวน Actual Booking กับจำนวน Allocation ที่ยังเหลือตรงกัน

Decision A ซึ่งอนุมัติเมื่อ 8 December 2026 กำหนดว่า:

- ไม่รองรับสถานะที่จำนวนไม่ตรงกัน ตัวอย่าง Actual Booking = 10 แต่ Allocation remaining = 8 ไม่ใช่สถานะเริ่มต้นของ FD-S18
- ไม่เพิ่ม Partial Release หรือกระบวนการอื่นเพื่อสร้างสถานะจำนวนไม่ตรงกัน
- ทุกครั้งที่ลดจำนวน ให้คำนวณจากจำนวนปัจจุบันที่ตรงกัน
- Returned Quantity = Previous Quantity − New Quantity
- จำนวนที่เคยคืนไปแล้วไม่อยู่ในจำนวนปัจจุบัน และต้องไม่ถูกคืนซ้ำ

ตัวอย่าง:

- Actual Booking ปัจจุบัน: 10
- Allocation คงเหลือ: 10
- New Quantity: 6
- Returned Quantity: 4

หากเคยลดจาก 10 เหลือ 6 ไปแล้ว ทั้ง Actual Booking และ Allocation คงเหลือเป็น 6 การลดครั้งถัดไปใช้ 6 เป็น Previous Quantity และไม่คืน 4 ที่คืนไปแล้วซ้ำ

เจตนาเดิมที่ยังคงไว้คือคืนเฉพาะจำนวนที่ลดในครั้งนี้ และไม่กระทบจำนวนที่เคยคืนไปแล้ว

### BR-06 — Available Balance Validation

ไม่ต้องตรวจสอบ Available ของ Monthly Pool ก่อนดำเนินการลดจำนวน

การลดจำนวนถือเป็นการคืน Spare Space ไม่ใช่การจอง Spare Space เพิ่ม

### BR-07 — Fully Released Allocation

หาก Allocation ที่เชื่อมกับ Actual Booking มีสถานะ `released` แล้ว จะไม่อนุญาตให้ใช้ FD-S18

### BR-08 — New Quantity Cannot Exceed Remaining Allocation

จำนวน Actual Booking หลังลดต้องไม่มากกว่าจำนวน Allocation ที่ยังเหลืออยู่

ตัวอย่างนี้ใช้แทนตัวอย่างเดิมที่จำนวนไม่ตรงกัน ข้อความกฎไม่เปลี่ยน Decision A, 8 December 2026 กำหนดให้จำนวนตรงกันก่อนเริ่ม และ Returned Quantity = Previous Quantity − New Quantity

| Item | Quantity |
|---|---:|
| Previous Actual Booking Quantity | 10 |
| Previous Allocation Remaining | 10 |
| New Actual Booking Quantity | 6 |
| Returned Quantity | 4 |
| New Allocation Remaining | 6 |

เงื่อนไขของตัวอย่าง:

- Actual Booking และ Allocation ต้องมีจำนวนคงเหลือตรงกันก่อนเริ่ม reduction
- New Quantity ต้องน้อยกว่า Previous Quantity
- New Quantity ต้องไม่เกิน Allocation Remaining
- Returned Quantity = Previous Quantity − New Quantity

### BR-09 — Mandatory Reduction Reason

ทุกครั้งที่ลดจำนวน Actual Booking ต้องมีเหตุผลประกอบ

กรณีลดจำนวนแล้วยังคงเหลือมากกว่า 0 ต้องกรอก Reduction Reason

กรณีลดเหลือ 0 ให้ใช้ Cancellation Reason ตาม BR-19 โดยไม่ต้องกรอก Reduction Reason ซ้ำ

### BR-10 — Reduction History Records

ทุกครั้งที่ลดจำนวนต้องสร้างประวัติแยกเป็นรายเหตุการณ์

ข้อมูลประวัติต้องประกอบด้วย:

- Actual Booking Number
- Previous Quantity
- New Quantity
- Returned Quantity
- Reduction Reason หรือ Cancellation Reason ตามกรณี
- Actor
- Timestamp

ประวัติแต่ละครั้งต้องไม่เขียนทับประวัติครั้งก่อน

### BR-11 — Role Permission

ใช้สิทธิ์เดียวกับ Full Cancellation ปัจจุบัน

| Role | Permission |
|---|---|
| SUPER_ADMIN | Allowed |
| ADMIN | Allowed |
| CS | Allowed |
| DOC | Denied (Read-only) |

ไม่มีการเพิ่ม Permission Key ใหม่

DOC ดู Reduction History ได้ และลดจำนวนไม่ได้ การอ่านประวัตินี้ใช้สิทธิ์อ่านเดิม ไม่เพิ่ม Permission Key

### BR-12 — No Cascade Cancellation

การลดจำนวนมีผลเฉพาะ Actual Booking ที่ผู้ใช้เลือก

- ไม่กระทบ Actual Booking อื่นใน Spare Booking เดียวกัน
- ไม่ยกเลิก Spare Booking หลัก
- ไม่ใช้ Cascade Cancellation
- หากลดเหลือ 0 ให้ยกเลิกเฉพาะ Actual Booking ที่เลือก

### BR-13 — Stale Data Protection

หากข้อมูล Actual Booking เปลี่ยนแปลงไปแล้ว หลังจากผู้ใช้งานเปิดหน้าจอไว้ ระบบต้องปฏิเสธคำขอที่ใช้ข้อมูลเก่า

ระบบต้อง:

- ไม่ดำเนินการลดจำนวนจากข้อมูลเก่า
- แจ้งผู้ใช้ให้โหลดข้อมูลล่าสุด
- ไม่เปลี่ยนแปลง Actual Booking หรือ Allocation จากคำขอที่ถูกปฏิเสธ

### BR-14 — Atomic Operation

การลดจำนวนต้องสำเร็จทั้งหมดหรือไม่สำเร็จทั้งหมด

หากขั้นตอนใดล้มเหลว ต้องไม่มีข้อมูลบางส่วนถูกบันทึกไว้

ครอบคลุม:

- Actual Booking
- Allocation
- Available
- Reduction History
- Audit หรือประวัติที่เกี่ยวข้องกับรายการนั้น

### BR-15 — Idempotency

คำขอซ้ำที่ใช้ Idempotency Key เดิมต้องไม่ทำให้เกิดการดำเนินการซ้ำ

ระบบต้อง:

- ไม่ลดจำนวนซ้ำ
- ไม่คืน Available ซ้ำ
- ไม่สร้าง Reduction History ซ้ำ
- ส่งผลลัพธ์เดิมของคำขอครั้งแรกกลับไป

### BR-16 — Successful Operation Result

เมื่อดำเนินการสำเร็จ ระบบต้องแสดงรายละเอียด:

- Actual Booking Number
- Previous Quantity
- New Quantity
- Returned Quantity
- Reduction Reason หรือ Cancellation Reason
- Actor
- Timestamp

### BR-17 — Reduction History Location

ต้องมีส่วน Reduction History ในหน้า Actual Booking Detail

หลักเกณฑ์:

- แสดงประวัติทั้งหมดของ Actual Booking รายการนั้น
- เรียงจากล่าสุดไปเก่าสุด
- สามารถเปิดดูรายละเอียดแต่ละครั้งได้
- DOC ดูประวัติได้
- ไม่จำเป็นต้องแสดงใน Activity / Audit Log ส่วนกลางตามข้อกำหนดนี้

### BR-18 — History After Cancellation

เมื่อ Actual Booking ถูกยกเลิกแล้ว ต้องยังสามารถดู Reduction History ได้

- แสดงประวัติทั้งหมด
- ไม่ซ่อนประวัติเมื่อสถานะเป็น Cancelled
- ไม่อนุญาตให้แก้ไขประวัติย้อนหลัง

### BR-19 — Reason Handling When Quantity Becomes Zero

เมื่อผู้ใช้ลด Actual Booking เหลือ 0:

- ใช้ Cancellation Reason เพียงช่องเดียว
- ไม่ต้องกรอก Reduction Reason ซ้ำ
- Cancellation Reason เป็นข้อมูลบังคับก่อนยืนยันการยกเลิก
- ต้องบันทึกเหตุผลดังกล่าวในประวัติการดำเนินการ

### BR-20 — Zero Quantity Releases the Current Matched Allocation

เมื่อผู้ใช้ลด Actual Booking เหลือ 0 และจำนวน Actual Booking กับ Allocation ที่ยังเหลือตรงกันก่อนเริ่ม Decision C, 8 December 2026 แยกคำสั่งนี้ออกจาก FD-S17:

- เปลี่ยน Allocation ที่เชื่อมกับ Actual Booking ที่เลือกเป็นสถานะ `released`
- Returned Quantity = Previous Quantity − 0 ซึ่งเท่ากับจำนวนที่ตรงกันทั้งก้อน
- คืนจำนวนนั้นเข้า Available
- เปลี่ยน Actual Booking ที่เลือกเป็น Cancelled
- ใช้ Cancellation Reason ของรายการที่เลือก และบันทึก Reduction History
- ไม่ยกเลิก Spare Booking หลัก
- ไม่เปลี่ยน Actual Booking อื่น
- ไม่ทำ Cascade Cancellation
- ไม่คืนจำนวนที่เคยคืนไปในการลดครั้งก่อนอีกครั้ง เพราะจำนวนนั้นไม่อยู่ในจำนวนปัจจุบันที่ตรงกัน

ตัวอย่าง:

| Item | Quantity |
|---|---:|
| Actual Booking ปัจจุบัน | 10 |
| Allocation คงเหลือ | 10 |
| New Quantity | 0 |
| Returned Quantity | 10 |
| Available เพิ่มครั้งนี้ | 10 |

ตัวอย่างการไม่คืนซ้ำ:

| Item | Quantity |
|---|---:|
| จำนวนเดิมก่อนการลดครั้งก่อน | 10 |
| คืนไปแล้วในการลดครั้งก่อน | 4 |
| Actual Booking ปัจจุบัน | 6 |
| Allocation คงเหลือ | 6 |
| New Quantity | 0 |
| Returned Quantity ครั้งนี้ | 6 |
| จำนวน 4 ที่เคยคืน | ไม่คืนซ้ำ |

เจตนาเดิมที่ยังคงไว้คือเมื่อเหลือ 0 ให้เปลี่ยน Allocation ที่เชื่อมกับรายการที่เลือกเป็นสถานะ `released` คืน Returned Quantity เข้า Available ยกเลิกเฉพาะ Actual Booking ที่เลือก ไม่ยกเลิก Spare Booking หลัก และไม่กระทบ Actual Booking อื่น

### BR-21 — Allocation Required

FD-S18 อนุญาตเฉพาะ Actual Booking ที่มี Allocation เชื่อมอยู่ และ Allocation ต้องมีจำนวนคงเหลือมากกว่า 0

- ไม่มี Allocation เชื่อมอยู่: ไม่อนุญาต
- Allocation มีสถานะ `released`: ไม่อนุญาต
- Allocation ยังมีจำนวนคงเหลือ: สามารถพิจารณาลดตาม Business Rules อื่นได้

### BR-22 — Actual Booking Status Eligibility

อนุญาตให้ลดจำนวนเฉพาะ Actual Booking ที่มีสถานะ Active

| Status | FD-S18 |
|---|---|
| Active | Allowed, subject to all other rules |
| Cancelled | Denied; view history only |

ห้ามเปลี่ยนแปลงจำนวนหรือประวัติของ Actual Booking ที่ Cancelled แล้ว

## 5. Quantity Calculation Rules

กำหนดคำศัพท์และหลักการคำนวณเพื่อให้การตีความ Business Rules เป็นไปในทิศทางเดียวกัน

| Variable | Meaning |
|---|---|
| Previous Actual Quantity | จำนวน Actual Booking ก่อนลด |
| New Actual Quantity | จำนวนที่ผู้ใช้ต้องการให้เหลือ |
| Remaining Allocation | จำนวนบน Allocation ที่สถานะยังเป็น `confirmed` |
| Returned Quantity | จำนวนที่คืนเข้า Available ในการดำเนินการครั้งนี้ |

หลักการ:

1. New Actual Quantity ต้องน้อยกว่า Previous Actual Quantity
2. New Actual Quantity ต้องไม่มากกว่า Remaining Allocation
3. Returned Quantity = Previous Quantity − New Quantity Decision A กำหนดให้ Previous Quantity เท่ากับ Remaining Allocation ก่อนเริ่ม ดังนั้นผลนี้เท่ากับ Remaining Allocation − New Actual Quantity
4. หาก New Actual Quantity มากกว่า 0 ระบบคง Actual Booking เป็น Active และ Allocation คงสถานะ `confirmed` Decision B และ Decision D, 8 December 2026
5. หาก New Actual Quantity เท่ากับ 0 ระบบดำเนินการตาม BR-03, BR-04, BR-19, BR-20 และ Decision C Actual Booking ที่เลือกเป็น Cancelled และ Allocation ที่เชื่อมกับรายการนั้นเป็น `released`
6. จำนวนที่เคยคืนไปแล้วไม่สามารถนำมาคืน Available ซ้ำได้

**Decision A, 8 December 2026.** ก่อนใช้หลักการเหล่านี้ Previous Actual Quantity กับ Remaining Allocation ต้องเท่ากัน Returned Quantity = Previous Quantity − New Quantity เพราะจำนวนตรงกัน ผลลัพธ์นี้เท่ากับ Remaining Allocation − New Actual Quantity การคำนวณที่เริ่มจาก Actual Booking 10 และ Remaining Allocation 8 ไม่ใช่กรณีที่รองรับ จำนวนที่เคยคืนไปแล้วอยู่นอกจำนวนปัจจุบันที่ตรงกัน และไม่ถูกคืนซ้ำ

## 6. User Workflow — Business-Level Flow

### 6.1 Partial Reduction (New Quantity > 0)

1. ผู้ใช้เปิด Actual Booking Detail
2. ผู้ใช้เลือกการลดจำนวน
3. ผู้ใช้ระบุ New Quantity
4. ผู้ใช้กรอก Reduction Reason
5. ระบบตรวจสอบเงื่อนไขตาม Business Rules
6. ผู้ใช้ยืนยัน
7. ระบบดำเนินการลดจำนวน
8. ระบบแสดงผลลัพธ์และบันทึก Reduction History

ผลลัพธ์:

- Actual Booking ยังคง Active
- Allocation คงสถานะ `confirmed` และเหลือตามจำนวนใหม่
- Container Type, Allocation ID และความสัมพันธ์กับ Actual Booking ไม่เปลี่ยน
- Available เพิ่มขึ้นตาม Returned Quantity

### 6.2 Reduction to Zero (New Quantity = 0)

1. ผู้ใช้เปิด Actual Booking Detail
2. ผู้ใช้เลือกการลดจำนวน
3. ผู้ใช้ระบุ New Quantity เป็น 0
4. ระบบแจ้งว่ารายการจะถูกยกเลิก
5. ผู้ใช้กรอก Cancellation Reason
6. ผู้ใช้ยืนยันการยกเลิก
7. ระบบตรวจสอบเงื่อนไขทั้งหมด
8. ระบบเปลี่ยน Allocation ที่เชื่อมกับ Actual Booking ที่เลือกเป็นสถานะ `released`
9. ระบบเปลี่ยน Actual Booking ที่เลือกเป็น Cancelled
10. ระบบแสดงผลลัพธ์และเก็บ Reduction History

ผลลัพธ์:

- Actual Booking ที่เลือกเป็น Cancelled
- Allocation ที่เชื่อมกับรายการนั้นเป็น `released`
- Available เพิ่มขึ้นตาม Returned Quantity
- Actual Booking อื่นไม่เปลี่ยนแปลง
- Spare Booking หลักไม่ถูก Cancel
- ไม่ทำ Cascade Cancellation
- Reduction History ยังคงเปิดดูได้

## 7. Business Constraints

ข้อจำกัดที่ต้องรักษา:

1. FD-S18 ไม่เพิ่มจำนวน Actual Booking
2. FD-S18 ไม่สร้าง Allocation ใหม่
3. FD-S18 ไม่เปลี่ยน Allocation link
4. FD-S18 ไม่คืน Returned Quantity ที่เคยคืนไปแล้วซ้ำ
5. FD-S18 ไม่ทำงานกับ Actual Booking ที่ไม่มี Allocation
6. FD-S18 ไม่ทำงานกับ Allocation ที่สถานะเป็น `released` แล้ว
7. FD-S18 ไม่ทำงานกับ Actual Booking ที่ Cancelled
8. FD-S18 ไม่กระทบ Actual Booking อื่น
9. FD-S18 ไม่ทำ Cascade Cancellation
10. DOC ไม่มีสิทธิ์ดำเนินการ
11. Reduction History เป็นข้อมูลที่แก้ไขย้อนหลังไม่ได้
12. การดำเนินการต้องเป็น Atomic
13. การส่งคำขอซ้ำต้องไม่ทำให้เกิดผลซ้ำ
14. Container Type ไม่เปลี่ยนจากการลดจำนวน
15. Allocation ID และความสัมพันธ์กับ Actual Booking ไม่เปลี่ยน

## 8. Acceptance Criteria — Business Acceptance

ถือว่าข้อกำหนดทางธุรกิจผ่านการตรวจสอบเมื่อสามารถยืนยันพฤติกรรมต่อไปนี้ได้:

- [ ] ลดจำนวน Actual Booking จาก 10 เหลือ 6 และคืน Available 4
- [ ] ไม่อนุญาตให้เพิ่มจำนวนผ่าน FD-S18
- [ ] ลดจำนวนแล้วต้องกรอก Reduction Reason
- [ ] ลดเหลือ 0 ต้องยืนยันและกรอก Cancellation Reason
- [ ] ลดเหลือ 0 แล้ว Allocation ที่เชื่อมกับรายการนั้นเป็นสถานะ `released`
- [ ] Returned Quantity ที่เคยคืนแล้วไม่ถูกคืนซ้ำ
- [ ] ปฏิเสธเมื่อ New Quantity มากกว่า Remaining Allocation
- [ ] ปฏิเสธเมื่อ Allocation มีสถานะ `released`
- [ ] ปฏิเสธเมื่อไม่มี Allocation เชื่อมอยู่
- [ ] ปฏิเสธเมื่อ Actual Booking เป็น Cancelled
- [ ] SUPER_ADMIN, ADMIN, CS สามารถดำเนินการได้
- [ ] DOC ไม่สามารถดำเนินการได้
- [ ] การลดจำนวนไม่กระทบ Actual Booking อื่น
- [ ] การลดจำนวนไม่ยกเลิก Spare Booking หลัก
- [ ] คำขอที่ใช้ข้อมูลเก่าถูกปฏิเสธ
- [ ] คำขอซ้ำด้วย Idempotency Key เดิมไม่สร้างผลซ้ำ
- [ ] หากเกิดข้อผิดพลาดต้องไม่มีการเปลี่ยนแปลงบางส่วน
- [ ] Reduction History เก็บข้อมูลครบถ้วน
- [ ] Reduction History เรียงล่าสุดไปเก่าสุด
- [ ] ยังคงดู Reduction History ได้เมื่อ Actual Booking เป็น Cancelled
- [ ] ผลลัพธ์หลังดำเนินการแสดงรายละเอียดครบถ้วน
- [ ] ปฏิเสธการเริ่มลดเมื่อ Actual Booking = 10 และ Allocation remaining = 8
- [ ] เมื่อเคยลดจนจำนวนตรงกันที่ 6 แล้ว การลดครั้งถัดไปไม่คืน 4 ที่คืนไปแล้ว
- [ ] ผู้ใช้ไม่ยืนยันเมื่อจะลดเหลือ 0 แล้ว Actual Booking, Allocation, Available และ Reduction History ไม่เปลี่ยน
- [ ] การลดครั้งที่สองใช้จำนวนล่าสุดเป็นฐาน
- [ ] การลดแต่ละครั้งสร้าง Reduction History รายการใหม่ และไม่เขียนทับประวัติเดิม
- [ ] Returned Quantity คำนวณจากจำนวนล่าสุด และไม่คืนจำนวนเดิมซ้ำ
- [ ] DOC ดู Reduction History ได้ และลดจำนวนไม่ได้
- [ ] Container Type ไม่เปลี่ยน
- [ ] Reduction to Zero ไม่ Cascade ไปยัง Actual Booking อื่น
- [ ] Spare Booking หลักไม่ถูก Cancel จาก FD-S18
- [ ] FD-S17 Full Cancellation ยังคง Cascade behavior เดิม
- [ ] Idempotency Key เดิมไม่ทำให้เกิดผลหรือ History ซ้ำ
- [ ] Stale data ถูกปฏิเสธ และผู้ใช้ต้องโหลดข้อมูลล่าสุด
- [ ] Reduction History ยังดูได้หลัง Actual Booking ถูก Cancelled

## 9. Decisions Summary

| Category | Decision |
|---|---|
| Reduction Model | Reduce quantity on existing Actual Booking |
| Increase Quantity | Not supported |
| Zero Quantity | Cancel Actual Booking |
| Quantity match before reduction | Decision A, 8 December 2026. Actual Booking quantity and remaining Allocation quantity must be equal. Actual Booking 10 with remaining Allocation 8 is not supported. No Partial Release is added. Returned Quantity = Previous Quantity − New Quantity. Previously returned quantity is not returned again |
| Returned Quantity | Previous Quantity − New Quantity, returned to Available. This is not an Allocation Status |
| Reason for Reduction | Mandatory |
| Reason for Zero | Cancellation Reason only |
| Permissions | SUPER_ADMIN, ADMIN, CS |
| DOC | Read-only |
| Cascade Cancellation | Not supported for FD-S18. Decision C, 8 December 2026. FD-S17 Full Cancellation is unchanged |
| Stale Data | Reject and require reload |
| Idempotency | Required |
| Atomic Operation | Required |
| Reduction History | Required |
| Cancelled History | Remains viewable and immutable |

## 9A. Decision A — Quantity match

**Approved:** 8 December 2026\
**Point closed:** Point 2, the mismatched-quantity state\
**FD-S18:** CLOSED by user approval on 8 December 2026

ผู้ใช้เลือก Option A: ไม่รองรับสถานะที่จำนวน Actual Booking และ Allocation คงเหลือไม่ตรงกัน

1. Actual Booking และ Allocation ต้องมีจำนวนคงเหลือตรงกันก่อนเริ่ม FD-S18 reduction
2. ไม่รองรับสถานะตัวอย่าง Actual Booking = 10 แต่ Allocation remaining = 8
3. ไม่เพิ่ม Partial Release หรือกระบวนการอื่นเพื่อสร้างสถานะจำนวนไม่ตรงกัน
4. ทุกครั้งที่ลดจำนวน ให้คำนวณจากจำนวนปัจจุบันที่ตรงกัน
5. Returned Quantity = Previous Quantity − New Quantity
6. การคืนจำนวนต้องไม่คืนซ้ำ และต้องไม่กระทบจำนวนที่เคยคืนไปแล้ว
7. ตัวอย่างและถ้อยคำใน BR-05 และ BR-20 ปรับให้สอดคล้องกับ Decision A โดยรักษาเจตนาเดิมเท่าที่ไม่ขัดแย้ง

ตัวอย่างใน BR-08 ถูกปรับเมื่อ 8 December 2026 ให้จำนวนตรงกันที่ 10 และ 10 ลดเหลือ 6 คืน Returned Quantity 4 ข้อความกฎของ BR-08 ไม่เปลี่ยน

## 9B. Decision B — Actual Booking status

**Approved:** 8 December 2026\
**Relationship to the rule set:** BR-03, BR-04, BR-09, BR-19, and BR-22 already state this outcome. Decision B records that clarification. It is not a second, conflicting rule.\
**FD-S18:** CLOSED by user approval on 8 December 2026

- เมื่อ New Quantity มากกว่า 0 Actual Booking คงสถานะ Active
- เมื่อ New Quantity เท่ากับ 0 Actual Booking ที่เลือกเปลี่ยนเป็น Cancelled
- เมื่อ New Quantity เท่ากับ 0 ต้องแสดงคำเตือนและขอการยืนยันก่อนดำเนินการ
- เมื่อผู้ใช้ไม่ยืนยัน ต้องไม่มีการเปลี่ยนแปลง Actual Booking, Allocation, Available หรือ Reduction History
- การลดเหลือ 0 ใช้ Cancellation Reason เท่านั้น ไม่ต้องใช้ Reduction Reason เพิ่มเติม
- DOC ดู Reduction History ได้ และลดจำนวนไม่ได้

## 9C. Decision C — Reduction to Zero is separate from FD-S17

**Approved:** 8 December 2026\
**Relationship to the rule set:** BR-12 and BR-20 already separate this command from cascade cancellation. Decision C records that boundary. FD-S17 remains the existing full-cancellation command and is not changed.\
**FD-S18:** CLOSED by user approval on 8 December 2026

FD-S18 Reduction to Zero:

- Cancel เฉพาะ Actual Booking ที่ผู้ใช้เลือก
- เปลี่ยนเฉพาะ Allocation ที่เชื่อมกับ Actual Booking นั้นเป็นสถานะ `released`
- Actual Booking อื่นใน Spare Booking เดียวกันไม่เปลี่ยนแปลง
- Spare Booking หลักยังคงอยู่และไม่ถูก Cancel
- ไม่ทำ Cascade Cancellation
- ใช้ Cancellation Reason ของรายการที่เลือก
- Reduction History ต้องถูกบันทึก

FD-S17 Full Cancellation คงพฤติกรรมเดิมที่บันทึกใน `31-phase-2-final-implementation.md` หัวข้อ Implemented มตินี้ไม่เปลี่ยนพฤติกรรมนั้น:

- Cancel Actual Booking ที่เลือก
- Cascade Cancel Actual Booking อื่นที่ยัง Active ใน Spare Booking เดียวกัน
- Release Allocation ที่ยัง Reserved หรือ Confirmed
- Cancel Spare Booking หลัก
- คง transaction, audit, history และ idempotency behavior เดิม

## 9D. Decision D — Allocation status and Returned Quantity

**Approved:** 8 December 2026\
**Relationship to the rule set:** Decision A sets Returned Quantity = Previous Quantity − New Quantity. Decision D names the allocation status for each result and states that Container Type does not change. FD-S16 still releases one whole allocation and is not changed.\
**FD-S18:** CLOSED by user approval on 8 December 2026

| Reduction Result | Actual Booking Status | Allocation Status |
|---|---|---|
| New Quantity > 0 | Active | `confirmed` |
| New Quantity = 0 | Cancelled | `released` |

- เมื่อ New Quantity มากกว่า 0 Allocation ยังคง `confirmed`
- เมื่อ New Quantity เท่ากับ 0 Allocation เปลี่ยนเป็น `released`
- Container Type ไม่เปลี่ยนจากการลดจำนวน
- Allocation ID และความสัมพันธ์กับ Actual Booking คงเดิม
- Returned Quantity คือจำนวนที่คืนเข้า Available ในเหตุการณ์นั้น
- `released` คือ Allocation Status หลัง Release ครบ ไม่ใช่ชื่อเรียกจำนวนที่คืน
- สูตรคือ Returned Quantity = Previous Quantity − New Quantity
- ห้ามคืนจำนวนที่เคยคืนไปแล้วซ้ำ

## 10. Phase Boundary and Approval

เอกสารฉบับนี้เป็น Business Rules Specification เท่านั้น

### Current Phase
**FD-S18 Final Business Rules CLOSED on 8 December 2026.**

ผู้ใช้รับรอง BR-01 ถึง BR-22 และ Decision A, B, C, and D เมื่อ 8 December 2026 การปิดนี้เป็นสถานะของ Business Rules เอกสารนี้ไม่ได้เริ่ม Technical Design หรือ Implementation

### Not Authorized Yet
- Technical Design
- API Contract Design
- Database Schema Design
- Migration Design
- Implementation
- Code Changes
- Test Implementation
- Commit / Push / Deployment

### Required Next Step

ผู้ใช้รับรองฉบับนี้เมื่อ 8 December 2026 และ FD-S18 Business Rules เป็น CLOSED

การปิดสถานะนี้ไม่ได้เริ่ม Technical Design และไม่ได้เริ่ม Implementation

---

**End of FD-S18 Final Business Rules Specification**
