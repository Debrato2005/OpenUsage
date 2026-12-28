# AT-53 encrypted quota history • Step 1

Only `OU_AT53_SCALE=full` exercises AT-53. A pilot pass does not qualify the product.
The SRS names quota rows, without specifying a table. This draft counts exactly
2,100,000 rows in one table, `quota_limits`, across 32,812 complete packets of
64 and a final packet of 32. It does not sum rows across tables. The alternative
of 2,100,000 distinct observations remains unqualified. Both pilots use the
same schema-32 generator with one legacy evidence marker, one credit and an
immediate predecessor after the first observation. Each limit has one window.
The verifier workspace already depends on both storage and the archive codec.

| Route | Oracle in at53_quota_backup.rs or existing coverage |
|---|---|
| Storage export, lib.rs 487–576 | `exercise` compares the file export after authenticated decryption with the independent ordinary snapshot, including SQLite user version and the 5 GiB bound. |
| OU-BACKUP-017, import lib.rs 95–277 | `encrypted` and `exercise` check the version, single header entry, authenticated records.sqlite name and exact size, frame overhead, fresh salt and nonce prefix, and absence of two known plaintext markers. Existing import test at 599 and storage backup_validation.rs at 1519 cover limits. |
| OU-BACKUP-018 | Both codec budgets fail one byte short and succeed at equality. Desktop backup.rs 265 and restore.rs 1699 cover caller guards separately. No actual disk exhaustion or desktop qualification here. |
| Content validation | `exercise` requires restore preview, generic and native validation to agree on the authenticated snapshot. Includes quota_validation.rs 19–50, quota_resets.rs 193–224 and reading_evidence.rs 395–427. |
| Archive apply, restore_apply.rs 135–277 | Restore to a separate live DB with an existing consent. Close and reopen. Check fresh home, historical identity, stopped monitoring, authentication required and no consents. |
| Checkpoint create, verify, read and apply | Repeat against a separate target using the original mapping and checkpoint metadata. Require the same history and records. |
| Fidelity | `signatures` streams every column in primary-key order through sha256sum with type tags, fixed-width integers and length-prefixed text. Counts include empty evidence and, at full scale, the partial final packet. Both restore paths must leave the source signatures and consent count intact. `history` compares full returned readings before and after, and checks IDs, percentages, page lengths and cursors independently. |

## Linux synthetic pilot evidence on 3b92f457

From the repository root use a private mode-0700 temporary HOME and TMPDIR
under /var/tmp, retaining the build cache via CARGO_HOME. Use four jobs and
the shared target under one project heavy lock. Remove that temporary tree on exit.

```sh
OU_AT53_SCALE=limits-pilot timeout 300 cargo test -q --offline --locked \
  --manifest-path tests/native/backup-verifier/Cargo.toml \
  --test at53_quota_backup -- --nocapture --test-threads=1
```

All modes require sha256sum on PATH and Unix checkpoint support. Storage
returns Unavailable for checkpoint creation on non-Unix hosts. Full mode also
requires Linux procfs and GNU df. The default limits pilot uses complete
packets. Only full mode checks a partial final packet.

The default is limits-pilot. For the second reproducer use snapshots-pilot.
Measurements below are from the Step 1 debug executable at f7b575f4.
After review, the harness releases archive memory after authenticated staging
and before the second export. It releases decrypted input before checkpoint
creation. Decrypt time now splits into prepare_restore and copy_payload.
Checkpoint creation, verification, read, validation and apply each report
elapsed time. The original measurements do not quantify those changes.
Linux getrusage supplied maximum RSS because GNU time was absent. Disk figures
are observed high water marks from inotify events and allocated blocks, counting
open anonymous staging files once by inode. Short-lived peaks may be missed.

| Measurement | limits-pilot | snapshots-pilot |
|---|---:|---:|
| Snapshots / limits | 329 / 21,056 | 21,000 / 21,000 |
| Image bytes / bytes per limit | 13,938,688 / 661.982 | 43,720,704 / 2,081.938 |
| Export / encrypt / decrypt (seconds) | 0.068 / 2.484 / 4.045 | 0.190 / 5.713 / 10.730 |
| Validate / archive apply (seconds) | 0.779 / 2.003 | 60.144 / unreachable |
| Peak RSS (KiB) / disk (bytes) | 136,900 / 60,112,896 | 211,796 / 93,958,144 |
| Exit / elapsed seconds | 0 / 19.42 | 101 / 80.19 |
| Linear full image estimate (bytes) | 1,390,161,703 | 4,372,070,400 |
| Required disk / RAM (bytes) | 6,317,968,757 / 6,634,388,636 | 15,263,694,848 / 18,562,023,424 |

The second pilot decrypted successfully, then validate_restore_input returned
InvalidBackup at the 60-second deadline (backup_validation.rs 303–308).
The timing implicates the progress handler. It does not isolate a particular query.
Keep the success assertion. Even a linear estimate for the first shape puts
validation near 78 seconds. Linked history can cost more than linear time.

The host had 13,650,083,840 bytes free and 7,679,220 KiB available RAM at
one check. The observation-heavy shape exceeds both budgets. The limits shape
clears the arithmetic gate only. No full run was attempted. Recheck before
a separately bounded full run. The full mode rounds the image up to 1.4 GB,
requires at least three images plus 2 GiB disk and four plus 1 GiB RAM,
and fails on insufficient capacity. These are test precautions, separate from
the app's free-space checks. Source, checkpoint, target and WAL can coexist
during recovery. Recheck actual space beyond the minimum before scaling.
