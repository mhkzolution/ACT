# Permission Matrix

**Status:** Authoritative source of truth for ACT permissions from Phase 1 onward, confirmed 1 December 2026  
**Sources:** this file, with `docs/requirements/requirements-and-architecture.md` as the companion specification  
**CRM references named by the product owner:** CRM-229, CRM-209, CRM-231, CRM-302  
**Those four CRM documents are not in this repository.** The Booking and Spare Space rows record the conclusion stated from them: Admin manages both the same way CS does, and no extra Admin restriction is added.

## Binding rules

1. Do not ask again about a requirement that is already confirmed. Admin manages Booking and Spare Space the same way CS does.
2. Super Admin inherits every confirmed permission of Admin, CS, and DOC, and also has System Settings, Security, and Database.
3. DOC is read-only for Booking and Spare Space, and can still manage Destination and Cut-off.
4. **ยังไม่ระบุ** is not a denial and not a grant. Do not infer either one.
5. Do not build Authorization Middleware from a permission that has no confirmed source.
6. Open question 13, DOC Contact management, stays open.
7. Phase 1 designs Authentication, User Management, and the Permission Architecture from this document. New confirmed permissions must be addable later without replacing the core model. A plausible architecture choice does not create a business rule.

Only cells marked **จัดการ**, **ดู**, or **ไม่มี** may be implemented. A cell marked **ยังไม่ระบุ** is not stored as allow or deny.

## Legend

| Mark | Meaning |
|------|---------|
| จัดการ | Create and edit, inside the business rules below |
| ดู | Read only |
| ไม่มี | The source states this role cannot do it |
| ยังไม่ระบุ | No confirmed source. Do not implement a grant or a denial |

Business rules that apply to every role:

- Customer, Shipper, Consignee, and Destination are not deleted. Use Active/Inactive.
- Booking is not deleted. Use Cancelled.
- Destination history cannot be exported.

## Confirmed cells

| การทำงาน | Super Admin | Admin | CS | DOC | ที่มา |
|----------|-------------|-------|----|-----|------|
| System Settings | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 5.2 และข้อสรุปว่า Super Admin มีสิทธิ์สูงสุด |
| Security | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 5.2 |
| Database | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 5.2 |
| Users | จัดการ | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 5.2 Admin ดูแล Users; Super Admin รวมสิทธิ์นี้ |
| Master Data | จัดการ | จัดการ | จัดการ CRM | ยังไม่ระบุ | สเปก 5.2; CS ดูแล CRM; รายละเอียด Contact ของ DOC ยังเป็นคำถามเปิดข้อ 13 |
| Customer ดูและแก้ไขทุกคน | จัดการ | จัดการ | จัดการ | ยังไม่ระบุ | สเปก 6.2 สำหรับ CS; Admin ดูแล Master Data; ไม่จำกัดตาม Owner |
| Booking ดู | จัดการ | จัดการ | จัดการ | ดู | สเปก 5.2, 6.8; ข้อสรุป Admin = CS; DOC read-only |
| Booking แก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | สเปก 6.8; CRM-229, CRM-209, CRM-231, CRM-302 ตามข้อสรุปที่ระบุ |
| Spare Space ดู | จัดการ | จัดการ | จัดการ | ดู | สเปก 5.2; ข้อสรุป DOC read-only |
| Spare Space แก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | ข้อสรุป Admin = CS; DOC read-only |
| Destination เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | จัดการ | สเปก 6.6 ทุก Role; ไม่มีการลบ |
| Destination Import/Export | จัดการ | จัดการ | ไม่มี | ไม่มี | สเปก 6.6 เฉพาะ Admin และ Super Admin; Import เป็น Create Only |
| ประวัติ Destination ดู | ดู | ดู | ดู | ดู | สเปก 6.6 |
| ประวัติ Destination Export | ไม่มี | ไม่มี | ไม่มี | ไม่มี | สเปก 6.6 |
| Cut-off เพิ่ม แก้ไข ลบ | จัดการ | จัดการ | จัดการ | จัดการ | สเปก 6.10 ทุก Role ทุก Voyage |
| DOC Tasks ดำเนินงานและเปลี่ยนสถานะ | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | จัดการ | สเปก 6.9 สำหรับ DOC; Super Admin รวมสิทธิ์ของ DOC |
| ตั้งค่า Notification และผู้รับ | จัดการ | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 6.11 |

Super Admin รวมทุกอย่างที่ Admin, CS และ DOC ทำได้ และเพิ่ม System Settings, Security และ Database

Admin จัดการ Booking และ Spare Space ได้เช่นเดียวกับ CS ไม่ได้ถูกจำกัดไว้ที่ Users, Master Data และ Operations เท่านั้น

DOC ดู Booking และ Spare Space ได้อย่างเดียว และยังแก้ Destination กับ Cut-off ได้ตามข้อยกเว้นในสเปก

## Not in this matrix

These stay out until a source states them. They are not denials.

- Permission to cancel a Booking, apart from DOC having no edit right
- Which roles edit Shipper, Consignee, Carrier, Vessel, and Voyage beyond Admin's Master Data duty and CS's CRM duty
- DOC access to Contact management (requirements open question 13)
- CS or Admin access to change a DOC Task, beyond Super Admin inheriting DOC's right
- Customer, Shipper, and Consignee import and export by role
- Who may view Booking, Spare Space, and Cut-off history
