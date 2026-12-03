import type { CentralDbDeps } from './central-db.ts'

export const CREATE_FEEDBACK_TABLES = `
CREATE TABLE IF NOT EXISTS feedback_submissions (
 id UUID PRIMARY KEY, category TEXT NOT NULL CHECK(category IN ('bug','feature','general')),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 10000), submitted_by TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','reviewing','resolved')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS feedback_attachments (
 id UUID PRIMARY KEY, submission_id UUID NOT NULL REFERENCES feedback_submissions(id),
 filename TEXT NOT NULL, content BYTEA NOT NULL CHECK(octet_length(content) <= 3145728));
CREATE INDEX IF NOT EXISTS feedback_created ON feedback_submissions(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS feedback_sender ON feedback_submissions(submitted_by, created_at);
CREATE INDEX IF NOT EXISTS feedback_attachment_submission ON feedback_attachments(submission_id);
`
export const createCentralFeedbackApi = (deps: CentralDbDeps) => ({
  feedbackClient: deps.getClient,
  feedbackTransaction: deps.withTransaction,
})
export type CentralFeedbackApi = ReturnType<typeof createCentralFeedbackApi>
