# Permission Matrix

**Status:** Authoritative source of truth for ACT permissions from Phase 1 onward, confirmed 1 December 2026. Destination cells were amended on 3 December 2026. Carrier cells were added on 3 December 2026 for Carrier Master V1. Vessel cells were added on 3 December 2026 for Vessel Master V1. Voyage cells were added on 3 December 2026 for Voyage Master V1. Customer, Shipper, Consignee, and Contact cells were added on 4 December 2026 when Phase 2 implementation of those selected directions was authorized. On 6 December 2026 the customer UAT decisions recorded Freight Booking cancellation inside Booking แก้ไข, Booking history inside Booking ดู, DOC Task manage for Admin and CS, and the inactive-Voyage limit on Cut-off. No permission key was added. The decision record is `docs/requirements/customer-uat-business-decisions-2026-12-06.md`. On 10 December 2026 the Project Owner approved `tracking_event.create` at manage for Super Admin, Admin, CS, and DOC. On 11 December 2026 the Project Owner authorized Tracking Overview reads. `tracking.view` is seeded at view for Admin, CS, and DOC. Super Admin has no grant row and uses the Super Admin Override. On 11 December 2026 the Project Owner authorized Current Tracking Data Correction. `tracking.current.update` is seeded at manage for Admin, CS, and DOC. Resource `tracking`, action `current.update`. Super Admin has no grant row and uses the Super Admin Override. DOC is not limited by Destination assignment. That seed was applied and verified on `act_test` on 11 December 2026. It was not applied to production `act`. On 11 December 2026 the Project Owner authorized `tracking.approval.manage`, resource `tracking.approval`, action `manage`, effect `manage` for Admin, CS, and DOC. Super Admin has no grant row and uses the Super Admin Override. DOC is not limited by Destination assignment. Migration `20261211120000_tracking_consolidated` seeds permission `20000000-0000-4000-8000-000000000048` and those three grants on `act_test` only. It is not applied to production `act`. On 10 December 2026 the Super Admin Override was confirmed as the authorization mechanism. It takes precedence over every grant and denial, including an explicit `deny`. `destination_history.export` is allowed for Super Admin through that override. ADMIN, CS, and DOC remain denied. No grant row is added. Unrelated cells are unchanged.\
**Sources:** this file, with `docs/requirements/requirements-and-architecture.md` as the companion specification  
**CRM references named by the product owner:** CRM-229, CRM-209, CRM-231, CRM-302  
**Those four CRM documents are not in this repository.** The Booking and Spare Space rows record the conclusion stated from them: Admin manages both the same way CS does, and no extra Admin restriction is added.

## Binding rules

1. Do not ask again about a requirement that is already confirmed. Admin manages Booking and Spare Space the same way CS does.
2. SUPER_ADMIN is authorized by a Super Admin Override at the authorization layer. The override takes precedence over every permission grant and denial, including an explicit `allow`, `view`, `manage`, or `deny` row. SUPER_ADMIN does not inherit permissions from ADMIN, CS, or DOC and does not need an individual grant row. The override covers permissions that exist now and permissions added later. SUPER_ADMIN must be an active authenticated user. Authentication, business validation, data integrity, mandatory reasons, approval requirements, and audit logging still apply. Phase A–C is committed on `main` as `b1ab5d0`. It is not pushed or deployed, and it is not production-verified. `permits()` applies the override at check time. Stored grants, including the SUPER_ADMIN `deny` on `destination_history.export`, are unchanged. Package A Tracking Overview reads are implemented. Tracking in-app notifications for `tracking.view` are implemented on `act_test`. Email delivery has no approved provider and stores a failed delivery. System Settings, Security, and Database remain Super Admin authorities under that override.
3. DOC is read-only for Booking, Spare Space, Destination, Carrier, Vessel, Voyage, Customer, Shipper, Consignee, and Contacts, and can still manage Cut-off. Manual Tracking Event creation is the separate `tracking_event.create` cell. Current Tracking Data Correction is the separate `tracking.current.update` cell. Proposal approval is the separate `tracking.approval.manage` cell. Neither cell grants Booking edit. `tracking.view` does not grant correction or approval.
4. **ยังไม่ระบุ** is not a denial and not a grant. Do not infer either one.
5. Do not build Authorization Middleware from a permission that has no confirmed source.
6. DOC may view Contacts and Contact details. DOC may not create, edit, change status, or view Contact history. This resolves requirements open question 13 for the Contact Master. A Contact snapshot inside Booking follows the confirmed Booking read-only permission and is not a Contact Master permission. FB-02, 6 December 2026, stores Contact Name, Email, and Phone for the Customer Contact, the Shipper Contact, and the Consignee Contact. It does not store a Vessel Code Snapshot.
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
- Destination history export uses the existing key `destination_history.export`. ADMIN, CS, and DOC remain ไม่มี. SUPER_ADMIN may export through the Super Admin Override. That authority takes precedence over the stored SUPER_ADMIN `deny` row. This rule does not add a permission key and does not insert a grant row. Destination history remains permanent.
- Destination history is permanent. This amends the five-year retention sentence in requirements §6.6 for Destination history only.
- `destination.create_update` does not grant Destination Code editing or Destination history. Those are separate cells.
- `carrier.create_update` does not grant Carrier history. Carrier Code cannot be edited after creation, so there is no Carrier code-edit cell.
- Carrier history is permanent.
- Vessel history is permanent.
- `vessel.create_update` does not grant Vessel history. It does grant Vessel Code edits. There is no separate Vessel code-edit cell. The Carrier on a Vessel cannot be changed after creation, so there is no Vessel carrier-edit cell.
- Voyage history is permanent.
- `voyage.create_update` does not grant Voyage history. It does grant Voyage Number edits. There is no separate Voyage number-edit cell. The Vessel on a Voyage cannot be changed after creation, so there is no Voyage vessel-edit cell.
- `customer.manage` remains the Phase 1 key. Customer view, ordinary edit, code edit, and history use the separate Customer cells below. `customer.create_update` does not grant Customer Code editing or Customer history.
- `shipper.create_update` and `consignee.create_update` do not grant code editing or history.
- `contact.create_update` does not grant Contact history.
- Customer, Shipper, Consignee, and Contact history are permanent.
- Freight Booking cancellation is included in Booking แก้ไข (FB-04, 6 December 2026). It uses `booking.update`. No cancellation key is added. DOC remains ไม่มี. A reason, the actor, and the time are required. This action does not release Spare Space allocations. FB-04 covers Freight Booking cancellation only.
- Actual Booking cancellation (FD-S17, 8 December 2026) requires both `booking.update` and `spare_space.update` at manage. Super Admin, Admin, and CS may cancel. DOC is denied and keeps the existing Actual Booking read access. No new permission key is added. A reason, the actor, and the time stay required. Existing audit, history, and idempotency behavior stays. FD-S18 quantity reduction is CLOSED on 8 December 2026 (BR-01 to BR-22 and Decisions A–D). Reduction to Zero is a separate operation from FD-S17 Full Cancellation: it does not cascade and does not cancel the parent Spare Booking. It uses the existing `booking.update` and `spare_space.update` manage grants. Super Admin, Admin, and CS may perform the reduction. DOC may view Reduction History through the existing `spare_space.view` access and cannot perform the reduction. No new permission key is added, and no existing grant changes.
- Booking history is included in Booking ดู (FB-07, 6 December 2026). No Booking history key is added. History is append-only through normal application behavior.
- DOC Tasks use the existing `doc_task.manage` key. FB-06, 6 December 2026, gives that action to Super Admin, Admin, CS, and DOC. No `doc_task.view` key is added. DOC Task permission does not grant Booking edit or cancel.
- Cut-off create, edit, and delete apply on an active Voyage (CO-03, 6 December 2026). On an inactive Voyage every role may view Cut-off and none may create, edit, or delete. No `cutoff.view` key is added. The three existing keys are unchanged.
- Cut-off history read (OD-CO-01, 8 December 2026) is allowed for Super Admin, Admin, CS, and DOC on an active Voyage and on an inactive Voyage. It uses the existing four-role read check. No new permission key is added. The three Cut-off write keys and their grants are unchanged. On an inactive Voyage, create, edit, and delete stay denied for every role.
- Manual Tracking Event creation uses `tracking_event.create` at manage for Super Admin, Admin, CS, and DOC (Project Owner, 10 December 2026, OD-AUTH-4). That key does not grant Booking edit, current tracking data, proposal approval, tracking documents, or external ingestion. `POST /api/v1/tracking-events` checks this key.
- Tracking Overview uses `tracking.view` at view for Admin, CS, and DOC (Project Owner, 11 December 2026). Resource `tracking`, action `view`. Super Admin has no grant row and uses the Super Admin Override. The key does not grant correction or approval.
- Current Tracking Data Correction uses `tracking.current.update` at manage for Admin, CS, and DOC (Project Owner, 11 December 2026). Resource `tracking`, action `current.update`. Super Admin has no grant row and uses the Super Admin Override. The key does not grant Booking edit, tracking approval, tracking documents, or the approval command. DOC is not limited to a destination assignment. `PATCH /api/v1/containers/:id/tracking` checks this key. A change into or out of tracking status `Completed` is rejected. A real field change writes `delay_since` and the three approved tracking notifications. A no-op writes neither.
- Proposal approval uses `tracking.approval.manage` at manage for Admin, CS, and DOC (Project Owner, 11 December 2026). Resource `tracking.approval`, action `manage`. Super Admin has no grant row and uses the Super Admin Override. DOC is not limited to a destination assignment. The key does not grant Booking edit, current-data correction, or `tracking.view`. The grant is seeded on `act_test` by `20261211120000_tracking_consolidated`. `TrackingApprovalGuard` checks this key. It is not applied to production `act`.

## Confirmed cells

| การทำงาน | Super Admin | Admin | CS | DOC | ที่มา |
|----------|-------------|-------|----|-----|------|
| System Settings | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 5.2 และข้อสรุปว่า Super Admin มีสิทธิ์สูงสุด |
| Security | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 5.2 |
| Database | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 5.2 |
| Users | จัดการ | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 5.2 Admin ดูแล Users; Super Admin รวมสิทธิ์นี้ |
| Master Data | จัดการ | จัดการ | จัดการ CRM | ดู | สเปก 5.2; CS ดูแล CRM. แถวนี้ไม่ใช่ permission key. DOC ดูได้อย่างเดียวตามแถว Master ที่ยืนยันด้านล่าง และไม่สร้าง ไม่แก้ไข ไม่เปลี่ยนสถานะ. ประวัติใช้แถวประวัติ. Binding rule 6 ปิดคำถามเปิดข้อ 13 สำหรับ Contact |
| Customer ดู | ดู | ดู | ดู | ดู | Customer Master, 4 December 2026; DOC ดูอย่างเดียว |
| Customer เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | Customer Master, 4 December 2026; ไม่มีการลบ และไม่มีเจ้าของรายบุคคล |
| Customer แก้ไขรหัส | จัดการ | จัดการ | จัดการ | ไม่มี | Customer Master, 4 December 2026; ไม่ตามมาจากสิทธิ์แก้ไขทั่วไป |
| ประวัติ Customer ดู | ดู | ดู | ไม่มี | ไม่มี | Customer Master, 4 December 2026 |
| Shipper ดู | ดู | ดู | ดู | ดู | Shipper Master, 4 December 2026 |
| Shipper เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | Shipper Master, 4 December 2026; ไม่มีการลบ |
| Shipper แก้ไขรหัส | จัดการ | จัดการ | ไม่มี | ไม่มี | Shipper Master, 4 December 2026; CS แก้ฟิลด์อื่นได้ แต่แก้รหัสไม่ได้ |
| ประวัติ Shipper ดู | ดู | ดู | ไม่มี | ไม่มี | Shipper Master, 4 December 2026 |
| Consignee ดู | ดู | ดู | ดู | ดู | Consignee Master, 4 December 2026 |
| Consignee เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | Consignee Master, 4 December 2026; ไม่มีการลบ |
| Consignee แก้ไขรหัส | จัดการ | จัดการ | ไม่มี | ไม่มี | Consignee Master, 4 December 2026; CS แก้ฟิลด์อื่นได้ แต่แก้รหัสไม่ได้ |
| ประวัติ Consignee ดู | ดู | ดู | ไม่มี | ไม่มี | Consignee Master, 4 December 2026 |
| Contact ดู | ดู | ดู | ดู | ดู | Contact Master, 4 December 2026 |
| Contact เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | Contact Master, 4 December 2026; ไม่มีการลบ |
| ประวัติ Contact ดู | ดู | ดู | ไม่มี | ไม่มี | Contact Master, 4 December 2026 |
| Booking ดู | จัดการ | จัดการ | จัดการ | ดู | สเปก 5.2, 6.8; ข้อสรุป Admin = CS; DOC read-only; FB-07, 6 December 2026 รวมประวัติ Booking ในแถวนี้ |
| Booking แก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | สเปก 6.8; CRM-229, CRM-209, CRM-231, CRM-302 ตามข้อสรุปที่ระบุ; FB-04, 6 December 2026 รวมการยกเลิก Freight Booking ในแถวนี้ |
| Spare Space ดู | จัดการ | จัดการ | จัดการ | ดู | สเปก 5.2; ข้อสรุป DOC read-only |
| Spare Space แก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | ข้อสรุป Admin = CS; DOC read-only |
| Destination ดู | ดู | ดู | ดู | ดู | Destination Master, 3 December 2026 |
| Destination เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | Destination Master, 3 December 2026; ไม่มีการลบ |
| Destination แก้ไขรหัส | จัดการ | จัดการ | ไม่มี | ไม่มี | Destination Master, 3 December 2026; ไม่ตามมาจากสิทธิ์แก้ไขทั่วไป |
| Destination Import/Export | จัดการ | จัดการ | ไม่มี | ไม่มี | สเปก 6.6 เฉพาะ Admin และ Super Admin; Import เป็น Create Only |
| ประวัติ Destination ดู | ดู | ดู | ไม่มี | ไม่มี | Destination Master, 3 December 2026 |
| ประวัติ Destination Export | จัดการ | ไม่มี | ไม่มี | ไม่มี | Confirmed 10 December 2026. Key `destination_history.export`. SUPER_ADMIN is allowed by the Super Admin Override, which takes precedence over the stored `deny`. ADMIN, CS, and DOC stay denied. No grant row is added. |
| Carrier ดู | ดู | ดู | ดู | ดู | Carrier Master, 3 December 2026 |
| Carrier เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | Carrier Master, 3 December 2026; ไม่มีการลบ และไม่มีการแก้รหัสหลังสร้าง |
| ประวัติ Carrier ดู | ดู | ดู | ไม่มี | ไม่มี | Carrier Master, 3 December 2026 |
| Vessel ดู | ดู | ดู | ดู | ดู | Vessel Master, 3 December 2026 |
| Vessel เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | Vessel Master, 3 December 2026; ไม่มีการลบ; แก้รหัสได้; ไม่แก้ Carrier หลังสร้าง |
| ประวัติ Vessel ดู | ดู | ดู | ไม่มี | ไม่มี | Vessel Master, 3 December 2026 |
| Voyage ดู | ดู | ดู | ดู | ดู | Voyage Master, 3 December 2026 |
| Voyage เพิ่มและแก้ไข | จัดการ | จัดการ | จัดการ | ไม่มี | Voyage Master, 3 December 2026; ไม่มีการลบ; แก้ Voyage Number ได้; ไม่แก้ Vessel หลังสร้าง |
| ประวัติ Voyage ดู | ดู | ดู | ไม่มี | ไม่มี | Voyage Master, 3 December 2026 |
| Cut-off เพิ่ม แก้ไข ลบ | จัดการ | จัดการ | จัดการ | จัดการ | สเปก 6.10 ทุก Role บน Voyage ที่ Active; CO-03, 6 December 2026 Voyage ที่ Inactive ดูได้อย่างเดียว |
| DOC Tasks ดำเนินงานและเปลี่ยนสถานะ | จัดการ | จัดการ | จัดการ | จัดการ | สเปก 6.9 สำหรับ DOC และ Super Admin; FB-06, 6 December 2026 เติม Admin และ CS ที่เคยเป็น ยังไม่ระบุ. ใช้ `doc_task.manage`. ไม่ให้สิทธิ์แก้หรือยกเลิก Booking |
| สร้าง Manual Tracking Event | จัดการ | จัดการ | จัดการ | จัดการ | Project Owner, 10 December 2026. Key `tracking_event.create`. OD-AUTH-4. ไม่ให้สิทธิ์ Booking แก้ไข, Current Tracking Data, Proposal Approval, หรือ Tracking Documents. ใช้กับ `POST /api/v1/tracking-events` |
| Tracking Overview ดู | ดู | ดู | ดู | ดู | Project Owner, 11 December 2026. Key `tracking.view`. Resource `tracking`, action `view`, effect `view` for Admin, CS, and DOC. Super Admin has no grant row and uses the Super Admin Override. Every destination. Not `booking.view`. Not correction, approval, notifications, or documents. |
| Current Tracking Data แก้ไข | จัดการ | จัดการ | จัดการ | จัดการ | Project Owner, 11 December 2026. Key `tracking.current.update`. Resource `tracking`, action `current.update`, effect `manage` for Admin, CS, and DOC. Super Admin has no grant row and uses the Super Admin Override. Every destination. Not `booking.update`, not `tracking.view`, and not `tracking.approval.manage`. Not completion or documents. A real field change writes `delay_since` and the three approved tracking notifications. |
| Proposal Approval | จัดการ | จัดการ | จัดการ | จัดการ | Project Owner, 11 December 2026. Key `tracking.approval.manage`. Resource `tracking.approval`, action `manage`, effect `manage` for Admin, CS, and DOC. Super Admin has no grant row and uses the Super Admin Override. Every destination. Not `tracking.view`, not `tracking.current.update`, and not `booking.update`. Seeded on `act_test` at `20000000-0000-4000-8000-000000000048` by `20261211120000_tracking_consolidated`. Not applied to production `act`. |
| ตั้งค่า Notification และผู้รับ | จัดการ | จัดการ | ยังไม่ระบุ | ยังไม่ระบุ | สเปก 6.11 |

SUPER_ADMIN receives authority through the Super Admin Override. That role does not inherit permissions from ADMIN, CS, or DOC. System Settings, Security, and Database remain Super Admin authorities. Phase A–C is committed on `main` as `b1ab5d0` and is not pushed or deployed. Stored grants other than the tracking seeds are unchanged. Tracking notification recipients are implemented on `act_test` and are not production-verified.

Admin จัดการ Booking และ Spare Space ได้เช่นเดียวกับ CS ไม่ได้ถูกจำกัดไว้ที่ Users, Master Data และ Operations เท่านั้น

DOC ดู Booking, Spare Space, Destination, Carrier, Vessel, Voyage, Customer, Shipper, Consignee, และ Contact ได้อย่างเดียว และยังแก้ Cut-off ได้ตามข้อยกเว้นในสเปก. DOC ดำเนินงาน DOC Tasks ได้ตาม FB-06 และการดำเนินงานนั้นไม่ให้สิทธิ์แก้ไขหรือยกเลิก Booking. DOC สร้าง Manual Tracking Event ได้ตาม `tracking_event.create` และการสร้างนั้นไม่ให้สิทธิ์แก้ไข Booking. DOC แก้ Current Tracking Data ได้ตาม `tracking.current.update` โดยไม่จำกัด Destination และการแก้นั้นไม่ให้สิทธิ์แก้ไข Booking. DOC อนุมัติ Proposal ได้ตาม `tracking.approval.manage` โดยไม่จำกัด Destination. Seed อยู่บน `act_test` จาก `20261211120000_tracking_consolidated` และยังไม่ถูกใช้กับ production `act`

## Not in this matrix

These stay out until a source states them. They are not denials.

- Customer, Shipper, and Consignee import and export by role
- Who may view Spare Space history. Cut-off history is OD-CO-01, 8 December 2026, and uses the existing four-role read check. Booking history is included in Booking ดู (FB-07, 6 December 2026) and is not a separate cell
