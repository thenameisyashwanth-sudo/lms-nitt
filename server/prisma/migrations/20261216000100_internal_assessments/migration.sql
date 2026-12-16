-- Keep unrecognised historical assessments on the existing approval path.
ALTER TABLE "assessment_components" ADD COLUMN "is_internal" BOOLEAN NOT NULL DEFAULT false;
UPDATE "assessment_components" SET "is_internal" = true
WHERE lower(trim(name)) ~ '^(cycle[ -]*test|ct|internal([ -]*(test|assessment))?|assignment|quiz|lab[ -]*test|mid[ -]*sem(ester)?)([ -]*[0-9]+)?$';
UPDATE assessment_configs SET rules_json = jsonb_set(rules_json, '{lockPolicy}',
  to_jsonb('Faculty publish internal marks directly. End-semester marks require approval. Published marks require a correction request.'::text))
WHERE rules_json->>'lockPolicy' = 'Lock component before HoD approval; post-publish changes require formal correction workflow.';
