# Public copy of the Season One evidence pack

This folder is the public copy of the evidence pack, made by `scripts/public_release.py` from the
research repository at commit `a27342b06016`. Two kinds of text were replaced, and nothing
else changed:

- the name of the subscription plan the language model was used through ("subscription plan");
- local paths of the backup directory ("<backup directory>").

No number, finding, citation, quotation or record was altered. `SHA256SUMS` here lists the public copies,
so `sha256sum -c SHA256SUMS` passes. The files whose text changed, with the SHA-256 of the original (kept in
the research repository and the Season One snapshot) and of this copy:

| File | Original SHA-256 | Public SHA-256 |
|---|---|---|
| `README.md` | `cdc92432fab7e04c08fd622ef5b067a8e9e407c5f1d35d19741abebfa2ae1f48` | `5d87b6e728b76bb87b122553772f090b9dde53b0e90b8b56018739eb978afe90` |
| `final-report.md` | `8d7e8a88f732e6f52cc6b3b1dfad4704bcb3ad5914664087e74b900bde4d0327` | `705fb17af9aaec98b31e242d588a1c9dac80720cf0a73ed8d65baba48be775be` |
| `research-summary.md` | `e23d7e13574788a8f3d9c1a76e1ac7da9bedd1e9e479907216d47f712186ea90` | `4a8d7b17e91081db7996143856fa441763a81acca8f9d8856d324714191b86e6` |
