-- History append-only protection and runtime grants.
-- The migration role must already exist, must own these tables, and must not be a superuser.
-- Role act_runtime must already exist. This file does not create roles or passwords.

CREATE TRIGGER "destination_field_changes_no_truncate"
BEFORE TRUNCATE ON "destination_field_changes"
FOR EACH STATEMENT
EXECUTE FUNCTION "destination_field_changes_reject_mutation"();

CREATE TRIGGER "carrier_field_changes_no_truncate"
BEFORE TRUNCATE ON "carrier_field_changes"
FOR EACH STATEMENT
EXECUTE FUNCTION "carrier_field_changes_reject_mutation"();

CREATE TRIGGER "vessel_field_changes_no_truncate"
BEFORE TRUNCATE ON "vessel_field_changes"
FOR EACH STATEMENT
EXECUTE FUNCTION "vessel_field_changes_reject_mutation"();

CREATE TRIGGER "voyage_field_changes_no_truncate"
BEFORE TRUNCATE ON "voyage_field_changes"
FOR EACH STATEMENT
EXECUTE FUNCTION "voyage_field_changes_reject_mutation"();

GRANT USAGE ON SCHEMA "public" TO "act_runtime";

GRANT SELECT, INSERT, UPDATE ON TABLE
    "users",
    "refresh_tokens",
    "destinations",
    "carriers",
    "vessels",
    "voyages"
TO "act_runtime";

GRANT SELECT, INSERT ON TABLE
    "destination_code_reservations",
    "monthly_pool_references"
TO "act_runtime";

GRANT SELECT ON TABLE
    "roles",
    "permissions",
    "role_permissions"
TO "act_runtime";

GRANT INSERT ON TABLE "security_audit_events" TO "act_runtime";

GRANT SELECT, INSERT ON TABLE
    "destination_field_changes",
    "carrier_field_changes",
    "vessel_field_changes",
    "voyage_field_changes"
TO "act_runtime";

REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE
    "destination_field_changes",
    "carrier_field_changes",
    "vessel_field_changes",
    "voyage_field_changes"
FROM "act_runtime";

GRANT USAGE, SELECT ON SEQUENCE "destination_code_seq" TO "act_runtime";
REVOKE UPDATE ON SEQUENCE "destination_code_seq" FROM "act_runtime";

REVOKE CREATE ON SCHEMA "public" FROM "act_runtime";
