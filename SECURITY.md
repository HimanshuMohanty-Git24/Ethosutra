# Security policy

## Supported versions

| Version | Supported |
|---|---|
| 1.0.x (Season One) | yes |
| earlier development states | no |

## Reporting a vulnerability

Please report security problems privately through GitHub's private vulnerability reporting: open the repository's
**Security** tab and choose **Report a vulnerability**. Do not open a public issue for a vulnerability.

Include what you found, how to reproduce it, and what you think its impact is. You should receive an acknowledgement
within a week. This is a one-person research project, so fixes are made on a best-effort basis.

## Scope

In scope:

- the Python package (`src/ethosutra`), including the CLI intelligence gateway, which runs locally installed model
  clients as subprocesses;
- the local dashboard service (`ethosutra live`), which is designed to listen on the loopback interface only;
- the static website (`website/`) and its deployment configuration (`website/public/_headers`,
  `website/public/_redirects`);
- anything in the repository that exposes credentials or private data.

Out of scope: the third-party model clients and providers themselves (report those to their vendors), and findings
that need an attacker who already controls the local machine.

## Design notes relevant to security

- **Model output is untrusted.** Replies are parsed against strict schemas and every proposed action is re-validated
  against authoritative state. Generated code is never executed. Simulated individuals get no tools, files, network
  access or approval-bypass flags.
- **No secrets in the repository.** Provider sign-in files and tokens stay with their clients; the gateway strips
  paid-API key variables from the environment of the processes it starts. The public tree is produced by
  `scripts/public_release.py`, which audits it for local names, paths, e-mail addresses and secret-like strings, and
  the release was scanned with gitleaks.
- **The website is static.** It has no backend, accounts or cookies; its data are files served from the same origin.
  Its one third-party request is Cloudflare Web Analytics' cookieless beacon, loaded only on the published address
  when a token is given at build time; the Content Security Policy allows that script and its endpoint and nothing
  else from outside.
