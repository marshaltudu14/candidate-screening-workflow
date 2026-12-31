# Candidate screening workflow (prototype)

## What it is
A recruiter uploads resumes for an open role. The system reads each one on the client's own server,
scores it against the recruiter's rubric, and automatically phones those who pass with an AI voice
agent (Sarvam AI) to collect further details. A dashboard shows what the workflow is doing and lets
the recruiter step in.

## Who uses it
A client's recruiters and HR leads. Candidates only receive the call.

## Settled by the client and owner
- Screening: rules plus self-hosted, CPU-capable ML models. A stronger model may be swapped in later
  without changing the workflow.
- Passed candidates are called automatically; the recruiter can step in anywhere.
- Recruiter configures the role: skills to look for and the call agent's context.
- Resumes are uploaded manually. HRMS sync is later and out of scope.
- Prototype: calls are simulated; the backend follows Sarvam's API so a real account can be connected.
- The public demo (on Vercel) uses sample data only; everything runs end to end locally.
- Web stack: Next.js with charts and motion; Python backend; Postgres.
