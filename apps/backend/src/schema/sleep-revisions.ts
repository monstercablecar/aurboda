/** Append-only sleep transport evidence. User database/export boundary matches raw_records. */
export const sleepRevisionTables: Record<string, string> = {
  sleep_record_revisions: `CREATE TABLE IF NOT EXISTS sleep_record_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), source TEXT NOT NULL, record_type TEXT NOT NULL,
    external_id TEXT, recorded_at TIMESTAMPTZ NOT NULL, received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    operation TEXT NOT NULL, data JSONB NOT NULL, payload_hash TEXT NOT NULL,
    UNIQUE(source, record_type, external_id, operation, payload_hash)
  );
  INSERT INTO sleep_record_revisions(source,record_type,external_id,recorded_at,received_at,operation,data,payload_hash)
    SELECT source,record_type,external_id,recorded_at,received_at,'upsert',data,md5(data::text)
    FROM raw_records WHERE record_type ILIKE '%sleep%' ON CONFLICT DO NOTHING;
  CREATE OR REPLACE FUNCTION older_sleep_revision(previous JSONB, incoming JSONB) RETURNS boolean AS $$
  DECLARE old_stamp TEXT; new_stamp TEXT;
  BEGIN
    IF jsonb_typeof(previous->'metadata'->'clientRecordVersion')='number' AND jsonb_typeof(incoming->'metadata'->'clientRecordVersion')='number' THEN
      IF (incoming->'metadata'->>'clientRecordVersion')::numeric < (previous->'metadata'->>'clientRecordVersion')::numeric THEN RETURN TRUE; END IF;
      IF (incoming->'metadata'->>'clientRecordVersion')::numeric > (previous->'metadata'->>'clientRecordVersion')::numeric THEN RETURN FALSE; END IF;
    END IF;
    old_stamp := previous->'metadata'->>'lastModifiedTime'; new_stamp := incoming->'metadata'->>'lastModifiedTime';
    RETURN COALESCE(new_stamp::timestamptz < old_stamp::timestamptz,FALSE);
  EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN FALSE;
  END $$ LANGUAGE plpgsql IMMUTABLE;
  CREATE OR REPLACE FUNCTION preserve_sleep_revision() RETURNS trigger AS $$
  DECLARE r raw_records; old_version TEXT; new_version TEXT;
  BEGIN
    IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
    IF r.record_type NOT ILIKE '%sleep%' THEN RETURN r; END IF;
    INSERT INTO sleep_record_revisions(source,record_type,external_id,recorded_at,operation,data,payload_hash)
      VALUES(r.source,r.record_type,r.external_id,r.recorded_at,CASE WHEN TG_OP='DELETE' THEN 'deleted' ELSE 'upsert' END,r.data,md5(r.data::text)) ON CONFLICT DO NOTHING;
    IF TG_OP = 'UPDATE' AND r.source='health_connect' THEN
      old_version := OLD.data->'metadata'->>'lastModifiedTime';
      new_version := NEW.data->'metadata'->>'lastModifiedTime';
      IF older_sleep_revision(OLD.data,NEW.data) THEN RETURN OLD; END IF;
      IF NEW.data->>'startTime' IS NOT NULL THEN NEW.recorded_at := (NEW.data->>'startTime')::timestamptz; END IF;
      RETURN NEW;
    END IF;
    RETURN r;
  END $$ LANGUAGE plpgsql;
  DO $$ BEGIN
    IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='raw_sleep_revision') THEN
      CREATE TRIGGER raw_sleep_revision BEFORE INSERT OR UPDATE OR DELETE ON raw_records FOR EACH ROW EXECUTE FUNCTION preserve_sleep_revision();
    END IF;
  END $$;`,
  sleep_activity_revision_guard: `CREATE OR REPLACE FUNCTION guard_sleep_activity_revision() RETURNS trigger AS $$
    BEGIN
      IF OLD.source='health_connect' AND OLD.activity_type IN ('sleep','nap')
         AND OLD.data->'metadata'->>'id' = NEW.data->'metadata'->>'id'
         AND older_sleep_revision(OLD.data, NEW.data) THEN RETURN OLD; END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql;
    DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='sleep_activity_revision_guard') THEN
      CREATE TRIGGER sleep_activity_revision_guard BEFORE UPDATE ON activities FOR EACH ROW EXECUTE FUNCTION guard_sleep_activity_revision();
    END IF; END $$;`,
}
