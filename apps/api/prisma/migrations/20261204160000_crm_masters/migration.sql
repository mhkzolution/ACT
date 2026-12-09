-- Customer, Shipper, Consignee, and Contacts.
-- Does not alter Phase 1 users, tokens, or security_audit_events.
-- Does not create Spare Space quantity tables.

CREATE TYPE "party_status" AS ENUM ('active', 'inactive');
CREATE TYPE "party_code_source" AS ENUM ('generated', 'manual');
CREATE TYPE "contact_parent_type" AS ENUM ('customer', 'shipper', 'consignee');

CREATE SEQUENCE "customer_code_seq" AS integer START WITH 1 MINVALUE 1 MAXVALUE 999999 NO CYCLE;
CREATE SEQUENCE "shipper_code_seq" AS integer START WITH 1 MINVALUE 1 MAXVALUE 999999 NO CYCLE;
CREATE SEQUENCE "consignee_code_seq" AS integer START WITH 1 MINVALUE 1 MAXVALUE 999999 NO CYCLE;

CREATE TABLE "customers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "numeric_code" INTEGER NOT NULL,
    "company_name" TEXT NOT NULL,
    "tax_id" TEXT,
    "afds_customer_code" TEXT,
    "address" TEXT NOT NULL,
    "sub_district" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "postal_code" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "status" "party_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,
    CONSTRAINT "customers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customers_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "customers_numeric_range" CHECK ("numeric_code" BETWEEN 1 AND 999999),
    CONSTRAINT "customers_code_format" CHECK ("code" = ('CUS-' || lpad("numeric_code"::text, 6, '0'))),
    CONSTRAINT "customers_country_format" CHECK ("country" ~ '^[A-Z]{2}$'),
    CONSTRAINT "customers_company_name_present" CHECK (char_length(btrim("company_name")) > 0),
    CONSTRAINT "customers_address_present" CHECK (char_length(btrim("address")) > 0),
    CONSTRAINT "customers_sub_district_present" CHECK (char_length(btrim("sub_district")) > 0),
    CONSTRAINT "customers_district_present" CHECK (char_length(btrim("district")) > 0),
    CONSTRAINT "customers_province_present" CHECK (char_length(btrim("province")) > 0),
    CONSTRAINT "customers_postal_code_present" CHECK (char_length(btrim("postal_code")) > 0),
    CONSTRAINT "customers_tax_id_digits" CHECK ("tax_id" IS NULL OR "tax_id" ~ '^[0-9]+$')
);

CREATE TABLE "customer_code_reservations" (
    "numeric_value" INTEGER NOT NULL,
    "source" "party_code_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_code_reservations_pkey" PRIMARY KEY ("numeric_value"),
    CONSTRAINT "customer_code_reservations_range" CHECK ("numeric_value" BETWEEN 1 AND 999999)
);

CREATE TABLE "customer_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customer_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_field_changes_reason" CHECK (char_length(btrim("reason")) > 0)
);

CREATE TABLE "shippers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "numeric_code" INTEGER NOT NULL,
    "company_name" TEXT NOT NULL,
    "tax_id" TEXT,
    "address" TEXT NOT NULL,
    "sub_district" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "postal_code" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "status" "party_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,
    CONSTRAINT "shippers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shippers_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "shippers_numeric_range" CHECK ("numeric_code" BETWEEN 1 AND 999999),
    CONSTRAINT "shippers_code_format" CHECK ("code" = ('SHP-' || lpad("numeric_code"::text, 6, '0'))),
    CONSTRAINT "shippers_country_format" CHECK ("country" ~ '^[A-Z]{2}$'),
    CONSTRAINT "shippers_company_name_present" CHECK (char_length(btrim("company_name")) > 0),
    CONSTRAINT "shippers_address_present" CHECK (char_length(btrim("address")) > 0),
    CONSTRAINT "shippers_sub_district_present" CHECK (char_length(btrim("sub_district")) > 0),
    CONSTRAINT "shippers_district_present" CHECK (char_length(btrim("district")) > 0),
    CONSTRAINT "shippers_province_present" CHECK (char_length(btrim("province")) > 0),
    CONSTRAINT "shippers_postal_code_present" CHECK (char_length(btrim("postal_code")) > 0),
    CONSTRAINT "shippers_tax_id_digits" CHECK ("tax_id" IS NULL OR "tax_id" ~ '^[0-9]+$')
);

CREATE TABLE "shipper_code_reservations" (
    "numeric_value" INTEGER NOT NULL,
    "source" "party_code_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shipper_code_reservations_pkey" PRIMARY KEY ("numeric_value"),
    CONSTRAINT "shipper_code_reservations_range" CHECK ("numeric_value" BETWEEN 1 AND 999999)
);

CREATE TABLE "shipper_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shipper_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shipper_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shipper_field_changes_reason" CHECK (char_length(btrim("reason")) > 0)
);

CREATE TABLE "consignees" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "numeric_code" INTEGER NOT NULL,
    "company_name" TEXT NOT NULL,
    "tax_id" TEXT,
    "address" TEXT NOT NULL,
    "sub_district" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "postal_code" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "status" "party_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,
    CONSTRAINT "consignees_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "consignees_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "consignees_numeric_range" CHECK ("numeric_code" BETWEEN 1 AND 999999),
    CONSTRAINT "consignees_code_format" CHECK ("code" = ('CNE-' || lpad("numeric_code"::text, 6, '0'))),
    CONSTRAINT "consignees_country_format" CHECK ("country" ~ '^[A-Z]{2}$'),
    CONSTRAINT "consignees_company_name_present" CHECK (char_length(btrim("company_name")) > 0),
    CONSTRAINT "consignees_address_present" CHECK (char_length(btrim("address")) > 0),
    CONSTRAINT "consignees_sub_district_present" CHECK (char_length(btrim("sub_district")) > 0),
    CONSTRAINT "consignees_district_present" CHECK (char_length(btrim("district")) > 0),
    CONSTRAINT "consignees_province_present" CHECK (char_length(btrim("province")) > 0),
    CONSTRAINT "consignees_postal_code_present" CHECK (char_length(btrim("postal_code")) > 0),
    CONSTRAINT "consignees_tax_id_digits" CHECK ("tax_id" IS NULL OR "tax_id" ~ '^[0-9]+$')
);

CREATE TABLE "consignee_code_reservations" (
    "numeric_value" INTEGER NOT NULL,
    "source" "party_code_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "consignee_code_reservations_pkey" PRIMARY KEY ("numeric_value"),
    CONSTRAINT "consignee_code_reservations_range" CHECK ("numeric_value" BETWEEN 1 AND 999999)
);

CREATE TABLE "consignee_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "consignee_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "consignee_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "consignee_field_changes_reason" CHECK (char_length(btrim("reason")) > 0)
);

CREATE TABLE "contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "parent_type" "contact_parent_type" NOT NULL,
    "parent_id" UUID NOT NULL,
    "contact_name" TEXT NOT NULL,
    "position" TEXT,
    "department" TEXT,
    "phone" TEXT,
    "mobile" TEXT,
    "email" TEXT,
    "email_key" TEXT,
    "notes" TEXT,
    "status" "party_status" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,
    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "contacts_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "contacts_name_present" CHECK (char_length(btrim("contact_name")) > 0),
    CONSTRAINT "contacts_email_key_match" CHECK (
        "email_key" IS NULL OR "email_key" = lower(btrim("email"))
    )
);

CREATE UNIQUE INDEX "contacts_parent_type_email_key_key" ON "contacts"("parent_type", "email_key");
CREATE INDEX "contacts_parent_type_parent_id_idx" ON "contacts"("parent_type", "parent_id");
CREATE INDEX "contacts_created_by_user_id_idx" ON "contacts"("created_by_user_id");
CREATE INDEX "contacts_status_idx" ON "contacts"("status");

CREATE TABLE "contact_field_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "contact_id" UUID NOT NULL,
    "field_name" TEXT NOT NULL,
    "previous_value" TEXT,
    "new_value" TEXT,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "contact_field_changes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "contact_field_changes_reason" CHECK (char_length(btrim("reason")) > 0)
);

CREATE UNIQUE INDEX "customers_code_key" ON "customers"("code");
CREATE UNIQUE INDEX "customers_numeric_code_key" ON "customers"("numeric_code");
CREATE INDEX "customers_created_by_user_id_idx" ON "customers"("created_by_user_id");
CREATE INDEX "customers_status_idx" ON "customers"("status");
CREATE INDEX "customers_tax_id_idx" ON "customers"("tax_id");
CREATE INDEX "customer_field_changes_customer_id_idx" ON "customer_field_changes"("customer_id");
CREATE INDEX "customer_field_changes_actor_user_id_idx" ON "customer_field_changes"("actor_user_id");

CREATE UNIQUE INDEX "shippers_code_key" ON "shippers"("code");
CREATE UNIQUE INDEX "shippers_numeric_code_key" ON "shippers"("numeric_code");
CREATE INDEX "shippers_created_by_user_id_idx" ON "shippers"("created_by_user_id");
CREATE INDEX "shippers_status_idx" ON "shippers"("status");
CREATE INDEX "shipper_field_changes_shipper_id_idx" ON "shipper_field_changes"("shipper_id");
CREATE INDEX "shipper_field_changes_actor_user_id_idx" ON "shipper_field_changes"("actor_user_id");

CREATE UNIQUE INDEX "consignees_code_key" ON "consignees"("code");
CREATE UNIQUE INDEX "consignees_numeric_code_key" ON "consignees"("numeric_code");
CREATE INDEX "consignees_created_by_user_id_idx" ON "consignees"("created_by_user_id");
CREATE INDEX "consignees_status_idx" ON "consignees"("status");
CREATE INDEX "consignee_field_changes_consignee_id_idx" ON "consignee_field_changes"("consignee_id");
CREATE INDEX "consignee_field_changes_actor_user_id_idx" ON "consignee_field_changes"("actor_user_id");
CREATE INDEX "contact_field_changes_contact_id_idx" ON "contact_field_changes"("contact_id");
CREATE INDEX "contact_field_changes_actor_user_id_idx" ON "contact_field_changes"("actor_user_id");

ALTER TABLE "customers"
    ADD CONSTRAINT "customers_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_field_changes"
    ADD CONSTRAINT "customer_field_changes_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_field_changes"
    ADD CONSTRAINT "customer_field_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "shippers"
    ADD CONSTRAINT "shippers_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shipper_field_changes"
    ADD CONSTRAINT "shipper_field_changes_shipper_id_fkey"
    FOREIGN KEY ("shipper_id") REFERENCES "shippers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shipper_field_changes"
    ADD CONSTRAINT "shipper_field_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "consignees"
    ADD CONSTRAINT "consignees_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "consignee_field_changes"
    ADD CONSTRAINT "consignee_field_changes_consignee_id_fkey"
    FOREIGN KEY ("consignee_id") REFERENCES "consignees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "consignee_field_changes"
    ADD CONSTRAINT "consignee_field_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "contacts"
    ADD CONSTRAINT "contacts_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "contact_field_changes"
    ADD CONSTRAINT "contact_field_changes_contact_id_fkey"
    FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "contact_field_changes"
    ADD CONSTRAINT "contact_field_changes_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "customer_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'customer history is append-only';
END;
$$;

CREATE FUNCTION "shipper_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'shipper history is append-only';
END;
$$;

CREATE FUNCTION "consignee_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'consignee history is append-only';
END;
$$;

CREATE FUNCTION "contact_field_changes_reject_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'contact history is append-only';
END;
$$;

CREATE TRIGGER "customer_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "customer_field_changes"
FOR EACH ROW EXECUTE FUNCTION "customer_field_changes_reject_mutation"();
CREATE TRIGGER "customer_field_changes_no_truncate"
BEFORE TRUNCATE ON "customer_field_changes"
FOR EACH STATEMENT EXECUTE FUNCTION "customer_field_changes_reject_mutation"();

CREATE TRIGGER "shipper_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "shipper_field_changes"
FOR EACH ROW EXECUTE FUNCTION "shipper_field_changes_reject_mutation"();
CREATE TRIGGER "shipper_field_changes_no_truncate"
BEFORE TRUNCATE ON "shipper_field_changes"
FOR EACH STATEMENT EXECUTE FUNCTION "shipper_field_changes_reject_mutation"();

CREATE TRIGGER "consignee_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "consignee_field_changes"
FOR EACH ROW EXECUTE FUNCTION "consignee_field_changes_reject_mutation"();
CREATE TRIGGER "consignee_field_changes_no_truncate"
BEFORE TRUNCATE ON "consignee_field_changes"
FOR EACH STATEMENT EXECUTE FUNCTION "consignee_field_changes_reject_mutation"();

CREATE TRIGGER "contact_field_changes_append_only"
BEFORE UPDATE OR DELETE ON "contact_field_changes"
FOR EACH ROW EXECUTE FUNCTION "contact_field_changes_reject_mutation"();
CREATE TRIGGER "contact_field_changes_no_truncate"
BEFORE TRUNCATE ON "contact_field_changes"
FOR EACH STATEMENT EXECUTE FUNCTION "contact_field_changes_reject_mutation"();

CREATE FUNCTION "contacts_require_active_parent"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    parent_status text;
BEGIN
    IF NEW.parent_type = 'customer' THEN
        SELECT status::text INTO parent_status FROM customers WHERE id = NEW.parent_id;
    ELSIF NEW.parent_type = 'shipper' THEN
        SELECT status::text INTO parent_status FROM shippers WHERE id = NEW.parent_id;
    ELSE
        SELECT status::text INTO parent_status FROM consignees WHERE id = NEW.parent_id;
    END IF;
    IF parent_status IS NULL THEN
        RAISE EXCEPTION 'contact parent not found';
    END IF;
    IF TG_OP = 'INSERT' AND parent_status <> 'active' THEN
        RAISE EXCEPTION 'contact parent is inactive';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.status = 'active' AND parent_status <> 'active' THEN
        RAISE EXCEPTION 'contact parent is inactive';
    END IF;
    NEW.email_key := NULLIF(lower(btrim(COALESCE(NEW.email, ''))), '');
    RETURN NEW;
END;
$$;

CREATE TRIGGER "contacts_require_active_parent"
BEFORE INSERT OR UPDATE ON "contacts"
FOR EACH ROW EXECUTE FUNCTION "contacts_require_active_parent"();

INSERT INTO "permissions" ("id", "key", "resource", "action") VALUES
    ('20000000-0000-4000-8000-000000000030', 'customer.view', 'customer', 'view'),
    ('20000000-0000-4000-8000-000000000031', 'customer.create_update', 'customer', 'create_update'),
    ('20000000-0000-4000-8000-000000000032', 'customer.code_update', 'customer', 'code_update'),
    ('20000000-0000-4000-8000-000000000033', 'customer_history.view', 'customer_history', 'view'),
    ('20000000-0000-4000-8000-000000000034', 'shipper.view', 'shipper', 'view'),
    ('20000000-0000-4000-8000-000000000035', 'shipper.create_update', 'shipper', 'create_update'),
    ('20000000-0000-4000-8000-000000000036', 'shipper.code_update', 'shipper', 'code_update'),
    ('20000000-0000-4000-8000-000000000037', 'shipper_history.view', 'shipper_history', 'view'),
    ('20000000-0000-4000-8000-000000000038', 'consignee.view', 'consignee', 'view'),
    ('20000000-0000-4000-8000-000000000039', 'consignee.create_update', 'consignee', 'create_update'),
    ('20000000-0000-4000-8000-000000000040', 'consignee.code_update', 'consignee', 'code_update'),
    ('20000000-0000-4000-8000-000000000041', 'consignee_history.view', 'consignee_history', 'view'),
    ('20000000-0000-4000-8000-000000000042', 'contact.view', 'contact', 'view'),
    ('20000000-0000-4000-8000-000000000043', 'contact.create_update', 'contact', 'create_update'),
    ('20000000-0000-4000-8000-000000000044', 'contact_history.view', 'contact_history', 'view');

INSERT INTO "role_permissions" ("role_id", "permission_id", "effect") VALUES
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000030', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000030', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000030', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000030', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000031', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000031', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000031', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000031', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000032', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000032', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000032', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000032', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000033', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000033', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000033', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000033', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000034', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000034', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000034', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000034', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000035', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000035', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000035', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000035', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000036', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000036', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000036', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000036', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000037', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000037', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000037', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000037', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000038', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000038', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000038', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000038', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000039', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000039', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000039', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000039', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000040', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000040', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000040', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000040', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000041', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000041', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000041', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000041', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000042', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000042', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000042', 'view'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000042', 'view'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000043', 'manage'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000043', 'manage'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000043', 'manage'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000043', 'deny'),
    ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000044', 'view'),
    ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000044', 'view'),
    ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000044', 'deny'),
    ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000044', 'deny');

GRANT SELECT, INSERT, UPDATE ON TABLE
    "customers", "shippers", "consignees", "contacts"
TO "act_runtime";

GRANT SELECT, INSERT ON TABLE
    "customer_code_reservations",
    "shipper_code_reservations",
    "consignee_code_reservations",
    "customer_field_changes",
    "shipper_field_changes",
    "consignee_field_changes",
    "contact_field_changes"
TO "act_runtime";

REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE
    "customer_field_changes",
    "shipper_field_changes",
    "consignee_field_changes",
    "contact_field_changes"
FROM "act_runtime";

GRANT USAGE, SELECT ON SEQUENCE "customer_code_seq" TO "act_runtime";
GRANT USAGE, SELECT ON SEQUENCE "shipper_code_seq" TO "act_runtime";
GRANT USAGE, SELECT ON SEQUENCE "consignee_code_seq" TO "act_runtime";
REVOKE UPDATE ON SEQUENCE "customer_code_seq" FROM "act_runtime";
REVOKE UPDATE ON SEQUENCE "shipper_code_seq" FROM "act_runtime";
REVOKE UPDATE ON SEQUENCE "consignee_code_seq" FROM "act_runtime";
