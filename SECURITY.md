# Security

ONE is a single-user personal app. Still, if you find a vulnerability:

- Do not open a public issue.
- Use GitHub's private vulnerability reporting on this repo (Security > Report a vulnerability).

In scope: the API routes in `apps/web/api`, OAuth flows, token storage, the public stats endpoint.
Secrets never live in the repo. If you spot one, report it and it gets rotated.
