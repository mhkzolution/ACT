-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('active', 'inactive');

-- CreateEnum
CREATE TYPE "permission_effect" AS ENUM ('manage', 'view', 'deny');

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "action" TEXT NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "effect" "permission_effect" NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role_id" UUID NOT NULL,
    "status" "user_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "replaced_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_audit_events" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "users_role_id_idx" ON "users"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_replaced_by_id_key" ON "refresh_tokens"("replaced_by_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "security_audit_events_target_id_idx" ON "security_audit_events"("target_id");

-- CreateIndex
CREATE INDEX "security_audit_events_actor_user_id_idx" ON "security_audit_events"("actor_user_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_id_fkey" FOREIGN KEY ("replaced_by_id") REFERENCES "refresh_tokens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_audit_events" ADD CONSTRAINT "security_audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "users" ADD CONSTRAINT "users_email_normalized" CHECK ("email" = lower("email"));

ALTER TABLE "users" ADD CONSTRAINT "users_version_positive" CHECK ("version" >= 1);

CREATE INDEX "refresh_tokens_user_id_active_idx" ON "refresh_tokens"("user_id") WHERE "revoked_at" IS NULL;

INSERT INTO "roles" ("id", "code", "name") VALUES
    ('10000000-0000-4000-8000-000000000001', 'SUPER_ADMIN', 'Super Admin'),
    ('10000000-0000-4000-8000-000000000002', 'ADMIN', 'Admin'),
    ('10000000-0000-4000-8000-000000000003', 'CS', 'CS'),
    ('10000000-0000-4000-8000-000000000004', 'DOC', 'DOC');

INSERT INTO "permissions" ("id", "key", "resource", "action") VALUES
    ('20000000-0000-4000-8000-000000000001', 'system_settings.manage', 'system_settings', 'manage'),
    ('20000000-0000-4000-8000-000000000002', 'security.manage', 'security', 'manage'),
    ('20000000-0000-4000-8000-000000000003', 'database.manage', 'database', 'manage'),
    ('20000000-0000-4000-8000-000000000004', 'users.manage', 'users', 'manage'),
    ('20000000-0000-4000-8000-000000000005', 'customer.manage', 'customer', 'manage'),
    ('20000000-0000-4000-8000-000000000006', 'booking.view', 'booking', 'view'),
    ('20000000-0000-4000-8000-000000000007', 'booking.update', 'booking', 'update'),
    ('20000000-0000-4000-8000-000000000008', 'spare_space.view', 'spare_space', 'view'),
    ('20000000-0000-4000-8000-000000000009', 'spare_space.update', 'spare_space', 'update'),
    ('20000000-0000-4000-8000-000000000010', 'destination.create_update', 'destination', 'create_update'),
    ('20000000-0000-4000-8000-000000000011', 'destination.import_export', 'destination', 'import_export'),
    ('20000000-0000-4000-8000-000000000012', 'destination_history.view', 'destination_history', 'view'),
    ('20000000-0000-4000-8000-000000000013', 'destination_history.export', 'destination_history', 'export'),
    ('20000000-0000-4000-8000-000000000014', 'cutoff.create', 'cutoff', 'create'),
    ('20000000-0000-4000-8000-000000000015', 'cutoff.update', 'cutoff', 'update'),
    ('20000000-0000-4000-8000-000000000016', 'cutoff.delete', 'cutoff', 'delete'),
    ('20000000-0000-4000-8000-000000000017', 'doc_task.manage', 'doc_task', 'manage'),
    ('20000000-0000-4000-8000-000000000018', 'notification_settings.manage', 'notification_settings', 'manage');

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect") VALUES
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000004', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000005', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000005', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000005', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000006', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000006', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000006', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000006', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000007', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000007', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000007', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000007', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000008', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000008', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000008', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000008', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000009', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000009', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000009', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000009', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000010', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000010', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000010', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000010', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000011', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000011', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000011', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000011', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000012', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000012', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000012', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000012', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000013', 'deny'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000013', 'deny'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000013', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000013', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000014', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000014', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000014', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000014', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000015', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000015', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000015', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000015', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000016', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000016', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000016', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000016', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000017', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000017', 'manage'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000018', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000018', 'manage');
