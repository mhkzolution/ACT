# American Commercial Transport (ACT)
## Requirements & Architecture Specification

**Document Version:** 1.0 — Draft for Development Planning  
**Project:** American Commercial Transport  
**System Type:** Internal CRM & Freight Forwarding Operations Management  
**Status:** Requirements Consolidation

---

# 1. Project Overview

American Commercial Transport (ACT) เป็นระบบภายในสำหรับบริหารจัดการลูกค้าและกระบวนการทำงานด้าน Freight Forwarding โดยเน้นการประสานงานระหว่าง Customer Service (CS) และ Documentation (DOC)

เป้าหมายของระบบ:

- รวมข้อมูลลูกค้าและข้อมูลปฏิบัติงานไว้ในระบบเดียว
- จัดการ Customer, Shipper, Consignee และ Contact
- จัดการ Carrier, Vessel, Voyage และ Destination
- จัดการ Spare Space และ Space Allocation
- จัดการ Booking และสถานะการดำเนินงาน
- จัดการ DOC Tasks และ Cut-off
- ติดตามประวัติการเปลี่ยนแปลงและตรวจสอบย้อนหลัง
- รองรับ Notification และการเชื่อมต่อระบบภายนอกในอนาคต

ACT เป็นระบบภายใน ไม่ใช่ Customer Portal และไม่ได้มีเป้าหมายเพื่อทดแทน AFDS

AFDS ยังคงเป็นระบบที่เกี่ยวข้องกับข้อมูลปฏิบัติงานบางส่วน โดย ACT จะรองรับการรับส่งข้อมูลผ่าน Excel Import/Export ในระยะแรก

# 2. Technology Stack

## 2.1 Frontend

- Next.js
- TypeScript
- Tailwind CSS
- shadcn/ui
- TanStack Table
- TanStack Query
- Zustand
- React Hook Form
- Zod
- date-fns
- date-fns-tz

## 2.2 Backend

- NestJS
- TypeScript
- REST API
- OpenAPI / Swagger
- JWT Authentication
- Refresh Token
- Pino Logging
- Sentry Error Monitoring

## 2.3 Database

- PostgreSQL
- Prisma ORM
- Prisma Migrate

## 2.4 Development Tools

- Monorepo
- pnpm Workspace
- Docker Compose
- ESLint
- Prettier
- GitHub Actions
- Vitest
- Supertest
- Playwright

# 3. Repository Architecture

ใช้ Monorepo โดยแยก Frontend และ Backend เป็นคนละ Application

โครงสร้างที่เสนอ:

```text
american-commercial-transport/
│
├── apps/
│   ├── web/                  # Next.js Frontend
│   └── api/                  # NestJS Backend
│
├── packages/
│   ├── api-client/           # Generated OpenAPI Client
│   ├── shared/               # Shared Utilities
│   └── config/               # Shared Configurations
│
├── infrastructure/
│   └── docker/
│
├── docs/
│   ├── requirements/
│   ├── architecture/
│   ├── database/
│   └── development/
│
├── docker-compose.yml
├── pnpm-workspace.yaml
├── package.json
└── README.md
```

หมายเหตุ: เป็นโครงสร้างเป้าหมายที่เสนอสำหรับเริ่มพัฒนา ยังไม่ใช่โครงสร้างที่สร้างขึ้นจริง

# 4. System Architecture

## 4.1 Development Environment

ในช่วงพัฒนา ทุกส่วนทำงานบนเครื่อง Development ของทีม

- Next.js Frontend
- NestJS Backend
- PostgreSQL ผ่าน Docker Compose

Frontend เรียก Backend ผ่าน REST API

Backend ติดต่อ PostgreSQL ผ่าน Prisma

## 4.2 Production Architecture — Initial Direction

แนวทางที่กำหนดไว้เบื้องต้น:

**Customer Environment**
- Frontend อยู่บน Server ของลูกค้า
- PostgreSQL Database อยู่บน Server ของลูกค้า

**Our Environment**
- NestJS Backend อยู่บน Server ของเรา
- Backend เชื่อมต่อ PostgreSQL ของลูกค้าผ่าน Direct Connection

Production Network Architecture, VPN, Firewall, CORS และ Authentication ระหว่าง Domain ยังต้องออกแบบและยืนยันก่อน Deploy จริง

# 5. Authentication & Authorization

## 5.1 Authentication

- Login ด้วย Email + Password
- ใช้ JWT Access Token
- ใช้ Refresh Token
- Backend เป็นผู้ตรวจสอบ Token
- รองรับ Logout และการเพิกถอน Refresh Token

รูปแบบการจัดเก็บ Refresh Token และ Cookie Policy ต้องยืนยันอีกครั้งเมื่อกำหนด Production Domain Architecture

## 5.2 User Roles

ระบบมี 4 Roles:

1. Super Admin
2. Admin
3. CS
4. DOC

หลักการสำคัญ:

- Super Admin ดูแล System Settings, Security และ Database
- Admin ดูแล Users, Master Data และ Operations
- CS ดูแลงานปฏิบัติการทั้งหมดที่เกี่ยวข้องกับ CRM, Booking และ Spare Space
- DOC มีสิทธิ์ดู Booking แบบ Read-only และดำเนินงาน DOC Tasks ตามสิทธิ์ที่กำหนด

DOC มีสิทธิ์แก้ไข Destination Master และ Cut-off ตามข้อยกเว้นที่ตกลงไว้

ต้องจัดทำ Permission Matrix ฉบับเต็มก่อนพัฒนา Authorization Middleware

# 6. Business Modules

## 6.1 CRM & Master Data

Master Data หลัก:

- Customer
- Contact
- Shipper
- Consignee
- Carrier
- Vessel
- Voyage
- Destination

หลักการ:

- Customer, Shipper และ Consignee เป็นคนละ Master Table
- Contact แต่ละรายการผูกกับ Master Record เพียงหนึ่งรายการ
- Master Records ใช้ Active/Inactive แทนการลบ
- รหัสหลักสร้างอัตโนมัติและต้องไม่ซ้ำ
- Admin สามารถแก้ไขรหัสได้ตามสิทธิ์
- เก็บ Audit History สำหรับข้อมูลที่กำหนด
- รองรับ Excel Import/Export ตามสิทธิ์และ Business Rules ของแต่ละ Master

## 6.2 Customer Management

ข้อมูล Customer ประกอบด้วย:

- Customer Code
- Company Name
- Tax ID
- Status
- AFDS Customer Code
- CS Owners
- Contacts

Customer Code ใช้รูปแบบ `CUS-000001`

CS สามารถดูและแก้ไข Customer ได้ทุกคน ไม่จำกัดตาม Owner

Customer ไม่มีการลบ มีเพียง Active/Inactive

รองรับ Import/Export และ Duplicate Detection โดยตรวจสอบ Tax ID และ Company Name

## 6.3 Contact Management

Contact Fields:

- Contact Name
- Position / Job Title
- Department
- Phone
- Mobile
- Email
- Notes
- Status

Contact แต่ละรายการต้องผูกกับ Customer, Shipper หรือ Consignee เพียงหนึ่งรายการ

เมื่อเลือก Contact ใน Booking ต้องแสดงเฉพาะ Contact ที่อยู่ภายใต้ Master ที่เลือก

Booking เก็บ Contact Snapshot แยกจาก Contact Master

## 6.4 Shipper & Consignee

Shipper Code: `SHP-000001`

Consignee Code: `CNE-000001`

ทั้งสองประเภทมี Master แยกกัน

รองรับ Active/Inactive และไม่อนุญาตให้ลบข้อมูล

Booking ต้องเลือก Shipper และ Consignee จาก Master เท่านั้น

## 6.5 Carrier, Vessel & Voyage

ความสัมพันธ์:

- Carrier หนึ่งรายมี Vessel ได้หลายลำ
- Vessel หนึ่งลำผูกกับ Carrier ได้หนึ่งราย
- Vessel หนึ่งลำมี Voyage ได้หลายรายการ
- Voyage หนึ่งรายการผูกกับ Vessel หนึ่งลำ
- Booking เลือก Voyage เป็นหลัก

Voyage Code ใช้ Voyage Number จากสายเรือ เช่น `012W`

Voyage Number ต้องไม่ซ้ำภายใน Vessel เดียวกัน

Voyage สามารถสร้างได้โดยยังไม่มี ETD และเพิ่ม ETD ภายหลังได้

## 6.6 Destination Management

Destination Fields:

- Destination Code
- Destination Name
- Country
- Port Code (UN/LOCODE)
- Status

Destination Code ใช้รูปแบบ `DST-000001`

ข้อกำหนด:

- Destination Code ต้องไม่ซ้ำ
- Port Code ต้องไม่ซ้ำ
- Destination Name สามารถซ้ำได้
- Destination ที่มี Port Code จัดเป็น Port
- Destination ที่ไม่มี Port Code จัดเป็น General Destination
- ไม่จำเป็นต้องแสดง Type เป็นคอลัมน์
- เพิ่มหรือลบ Port Code ได้ และประเภทเปลี่ยนตามข้อมูลโดยอัตโนมัติ
- Destination หนึ่งรายการสามารถอยู่ในหลาย Voyage
- Destination Master ไม่อนุญาตให้ลบ

ทุก Role สามารถจัดการ Destination Master ตามข้อยกเว้นที่ตกลงไว้ รวมถึง Import/Export โดย Import และ Export อนุญาตเฉพาะ Admin และ Super Admin

Import ใช้หลัก Create Only ไม่อัปเดตข้อมูลเดิม

รองรับ Excel และ CSV

Validation สำคัญ:
- Destination Name และ Country เป็นข้อมูลบังคับ
- Port Code เป็นข้อมูลไม่บังคับ
- หากมี Port Code ต้องตรวจสอบ UN/LOCODE
- Country ต้องสอดคล้องกับ Port Code
- Duplicate Destination Code และ Duplicate Port Code ต้อง Skip
- Destination Name ซ้ำต้องแสดง Warning และให้ผู้ใช้ยืนยันรายรายการ
- Import รองรับ Batch Processing
- หากระบบขัดข้อง ให้หยุดประมวลผลและเก็บรายการที่สำเร็จไปแล้ว

Destination Master ต้องเก็บ Audit History โดย:
- บันทึกแยกตาม Field
- เก็บ Old Value และ New Value
- เก็บผู้แก้ไขและเวลา
- เก็บ 5 ปีนับจากวันที่แก้ไขแต่ละครั้ง
- ทุก Role ดูประวัติได้
- ไม่อนุญาตให้ Export ประวัติ

## 6.7 Spare Space Management

Spare Space เป็นระบบบริหาร Space ที่บริษัทตกลงกับ Carrier เอง ไม่ใช่ยอดที่ Carrier อนุมัติให้จอง

หลักการ:

- Spare Booking ผูกกับ Vessel/Voyage
- แยก Coast เป็น WC และ EC
- หนึ่ง Coast Document มีได้หลาย Vessel Tables
- แต่ละ Vessel Table เป็นรายการแยกกัน
- ETD เป็นข้อมูลสำคัญ
- เมื่อ ETD เปลี่ยน ต้องเก็บประวัติเดิมและข้อมูลใหม่

แนวคิดข้อมูล:

- Agreed Space = Space ที่บริษัทตกลงไว้
- Allocated Space = Space ที่ถูกจองหรือกันไว้
- Available Space = Agreed Space หัก Allocation ที่ยัง Active

การคำนวณ Available ต้องป้องกันการนับซ้ำระหว่าง Reserved และ Confirmed

ระบบต้องป้องกัน:
- Available ติดลบ
- Over-allocation
- Concurrent Allocation
- การคืน Space ซ้ำ
- การเปลี่ยนจำนวนโดยไม่มี Transaction History

รายละเอียด Container Type, Reservation Expiration และ Allocation Dimension ยังต้องสรุปเพิ่มเติม

## 6.8 Booking Management

Booking เป็นศูนย์กลางการทำงานของ ACT

Booking ต้องผูกกับ:

- Customer
- Customer Contact
- Shipper
- Shipper Contact
- Consignee
- Consignee Contact
- Voyage

Booking Number เป็นหมายเลขจาก AFDS และ CS เป็นผู้กรอกเอง

Draft สามารถบันทึกได้แม้ยังไม่มี Booking Number

Draft ขั้นต่ำ:
- Customer
- Vessel/Voyage

ข้อมูลอื่น เช่น Shipper, Consignee, ETD และ Space สามารถเพิ่มภายหลังได้

Booking เก็บ Master Reference และ Snapshot

การแก้ไข Master ไม่เปลี่ยนข้อมูล Snapshot ของ Booking เดิม

CS สามารถแก้ไข Booking ได้ทุกคน โดยต้องเก็บ Audit History

Booking ไม่อนุญาตให้ลบ ใช้สถานะ Cancelled แทน

เมื่อ Cancel:
- ต้องระบุเหตุผล
- เก็บผู้ยกเลิกและเวลา
- คืน Space ทันที
- เก็บประวัติ Allocation
- DOC Tasks เปลี่ยนเป็น Cancelled

หากนำ Booking Number ที่ Cancelled แล้วกลับมาใช้ ต้องสร้าง Booking Record ใหม่ ไม่ใช้ข้อมูลเดิม

สถานะ Booking และ Transition Rules ต้องสรุปเป็น State Machine ก่อน Implement

## 6.9 DOC Operations

DOC Tasks มี 3 ประเภท:

- SI
- VGM
- B/L

Task สร้างอัตโนมัติทันทีเมื่อสร้าง Booking แม้ Booking ยังเป็น Draft

Task Status:

- Pending
- Completed

เมื่อ Booking ถูก Cancelled งาน DOC Tasks ทั้งหมดเปลี่ยนเป็น Cancelled และเก็บประวัติไว้

DOC สามารถทำงาน DOC Tasks และเปลี่ยนสถานะของ Task ได้ตามสิทธิ์

เมื่อเปลี่ยน Completed กลับเป็น Pending ต้องระบุเหตุผล

หลักฐานการ Completed:
- วันที่
- Document Number
- Remarks
- ผู้ดำเนินการ
- วันและเวลา
- File Attachment (Optional)

## 6.10 Cut-off Management

Cut-off มี 3 ประเภท:

- CY
- SI/eSI
- VGM

แต่ละ Voyage สามารถมี Cut-off ได้ครบทุกประเภท บางประเภท หรือไม่มีเลย

Cut-off เก็บ Date + Time

แสดงผลตาม ICT (UTC+7) และจัดเก็บเวลาใน Database เป็น UTC

ทุก Role สามารถเพิ่ม แก้ไข และลบ Cut-off ของทุก Voyage ได้

ทุกการเปลี่ยนแปลงต้องมี:
- Old Value
- New Value
- Reason
- Editor
- Edited At
- Source

เมื่อ Cut-off เปลี่ยน:
- แจ้ง CS และ DOC
- ยกเลิก Reminder Schedule เดิม
- สร้าง Reminder ใหม่
- แจ้งเตือนตามเงื่อนไข 7/3/1 วัน

เมื่อ Cut-off ถูกลบ:
- ต้องระบุเหตุผล
- ยกเลิก Reminder ที่กำหนดไว้
- แจ้ง CS และ DOC
- เก็บ Revision History

## 6.11 Notification

ช่องทาง Notification:

- ACT Notification Center
- Email
- LINE OA
- LINE Group

Admin เป็นผู้กำหนดการตั้งค่าและผู้รับการแจ้งเตือน

Notification ต้องมี:
- Category
- Recipient
- Read/Unread
- Timestamp
- Related Record

ระบบต้อง Retry เมื่อส่ง Notification ไม่สำเร็จตามจำนวนและระยะเวลาที่ตกลงไว้

หาก Channel ไม่พร้อมใช้งาน ให้บันทึกสถานะและใช้ Channel อื่นที่พร้อมใช้งาน

# 7. Audit & Data Integrity

ระบบต้องมี Audit History สำหรับ Business Operations ที่สำคัญ เช่น:

- Booking Changes
- Master Data Changes
- ETD Revisions
- Cut-off Revisions
- Space Allocation
- Customer / Shipper / Consignee Snapshot Changes
- Destination Changes

ข้อมูลสำคัญต้องใช้ Database Transaction เพื่อให้ข้อมูลหลักและ Audit History สำเร็จพร้อมกัน

กรณีเกิด Database Error ต้อง Rollback การแก้ไขทั้งหมดใน Transaction นั้น

ต้องป้องกัน Concurrent Updates โดยใช้ Version Check หรือ Optimistic Locking ในกรณีที่เหมาะสม

# 8. Development Standards

## 8.1 API

- REST API
- API Versioning เช่น `/api/v1`
- Swagger / OpenAPI
- Generate TypeScript API Client จาก OpenAPI
- Backend เป็นแหล่งข้อมูลหลักของ API Contract

## 8.2 Frontend State

- TanStack Query สำหรับ Server State
- Zustand สำหรับ Client State

## 8.3 Forms

- React Hook Form
- Zod

## 8.4 Tables

- TanStack Table
- รองรับ Server-side Filtering และ Pagination
- รองรับ Sorting, Column Visibility และ Row Selection

## 8.5 Date & Time

- date-fns
- date-fns-tz
- Database เก็บ UTC
- Display ใช้ Asia/Bangkok

## 8.6 Logging

- Pino
- Sentry
- ห้าม Log Password, Token หรือ Secret

# 9. Testing Strategy

ใช้ Automated Testing ทุกระดับ:

- Unit Testing: Vitest
- Integration Testing: Supertest
- End-to-End Testing: Playwright

Business Rules ที่ต้องมี Test Coverage:

- Authentication
- Authorization
- Customer / Contact Relationships
- Booking Workflow
- Space Allocation
- Cut-off Notifications
- Audit History
- Import Validation
- Concurrency Handling

# 10. Git & CI/CD

GitHub Flow:

- `main` เป็น Branch หลัก
- ใช้ Feature Branch
- ใช้ Pull Request
- ต้องผ่าน CI ก่อน Merge

Branch Naming:

- `feat/`
- `fix/`
- `refactor/`
- `docs/`

Quality Tools:
- ESLint
- Prettier

GitHub Actions ตรวจสอบ:
- Lint
- Type Check
- Automated Tests
- Production Build

# 11. Environment Management

แยก Environment:

- `.env.example`
- `.env`
- `.env.test`
- Production Server Environment Variables / Secret Manager

ห้าม Commit Secret จริงขึ้น Git

Development ใช้ Docker Compose และ PostgreSQL Container

# 12. Database Migration & Backup

ใช้ Prisma Migrate

ทุก Schema Change ต้องผ่าน Migration File และเก็บใน Git

Production Backup Policy เบื้องต้น:

- Backup ทุกวัน
- เก็บย้อนหลัง 30 วัน
- รองรับ Restore
- ทดสอบ Restore เป็นระยะ

Production Backup Ownership และ Storage ต้องยืนยันกับลูกค้าก่อน Deploy

# 13. Development Roadmap — Proposed

ลำดับการพัฒนาที่เสนอ:

**Phase 0 — Project Foundation**
- Monorepo
- pnpm Workspace
- Next.js
- NestJS
- PostgreSQL
- Prisma
- Docker Compose
- CI/CD
- Testing Setup
- Shared UI Components

**Phase 1 — Authentication & Authorization**
- Login
- JWT / Refresh Token
- User Management
- Role Management
- Permission Framework

**Phase 2 — Master Data & CRM**
- Customer
- Contact
- Shipper
- Consignee
- Carrier
- Vessel
- Voyage
- Destination

**Phase 3 — Spare Space Management**
- Agreed Space
- Space Allocation
- Available Space
- Reservation
- Allocation History

**Phase 4 — Booking Management**
- Booking Create/Edit
- Booking Status
- Snapshot
- Activity
- Booking Audit History
- Space Allocation Integration

**Phase 5 — DOC Operations**
- DOC Tasks
- Cut-off
- DOC Dashboard
- Notification Center

**Phase 6 — Reporting & Integrations**
- Excel Import/Export
- PDF Export
- Email
- LINE OA / LINE Group
- AFDS Data Exchange
- Carrier Data Integration

**Phase 7 — Production Readiness**
- Security Review
- Performance Testing
- Database Backup / Restore
- Deployment
- Monitoring

หมายเหตุ: Roadmap นี้เป็นข้อเสนอการจัดลำดับพัฒนา ต้องตรวจสอบ Dependency และ Acceptance Criteria ก่อนล็อกแต่ละ Phase

# 14. Open Questions — ห้าม AI เดา Business Rules

ประเด็นต่อไปนี้ยังต้องยืนยันก่อน Implement ส่วนที่เกี่ยวข้อง:

1. Spare Space: Container Type Master และรายการประเภท Container
2. Spare Space: Allocation แยกตาม Voyage + Container Type หรือรวม Destination ด้วย
3. Spare Space: Reservation Expiration และเงื่อนไขการคืน Space
4. Booking: Status Transition และเงื่อนไขเปลี่ยนสถานะ
5. Booking: Validation เมื่อเปลี่ยนจาก Draft ไปสถานะถัดไป
6. Carrier Master: รายละเอียด Fields
7. Customer / Shipper / Consignee: รายละเอียด Fields และ Search Filters ที่ยังไม่ครบ
8. Vessel Code Snapshot: พฤติกรรมเมื่อแก้ไข Vessel Code
9. Production: Network Connectivity และ Direct Database Connection
10. Production: CORS, Domain, VPN และ Authentication Policy
11. Production: Database Backup Ownership
12. Production: การอัปเดต Backend และการจัดการ Version Compatibility
13. DOC Master Data: ตรวจสอบความสอดคล้องของสิทธิ์ Contact Management กับข้อกำหนด DOC Read-only ฉบับล่าสุด
14. Carrier API / Email Integration: วิธีเข้าถึงข้อมูลและสิทธิ์จากผู้ให้บริการ

AI และ Developer ต้องไม่สร้าง Business Rules เองเมื่อยังไม่มีคำตอบที่ยืนยันแล้ว

# 15. Development Principles

1. Backend เป็นผู้บังคับใช้ Business Rules และ Permission ทั้งหมด
2. Frontend ไม่ใช่ Security Boundary
3. ห้ามฝัง Secret หรือ Business Logic สำคัญไว้ใน Frontend
4. ทุก Business Transaction ที่สำคัญต้องตรวจสอบความถูกต้องของข้อมูล
5. การแก้ไขข้อมูลสำคัญต้องมี Audit History
6. ห้ามลบข้อมูลธุรกิจที่ต้องเก็บประวัติ ให้ใช้สถานะหรือ Soft Delete ตามข้อกำหนด
7. ใช้ Database Constraints และ Transactions เพื่อรักษาความถูกต้อง
8. ต้องมี Automated Tests สำหรับ Business Rules
9. ห้าม AI เดาข้อกำหนดที่ยังไม่ยืนยัน
10. ต้องอัปเดต Documentation เมื่อ Business Rules หรือ Architecture เปลี่ยนแปลง

---

**End of Specification — Draft for Development Planning**
