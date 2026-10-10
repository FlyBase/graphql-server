# c6a GraphQL security acceptance — October10,2026

The runtime is Node24 with the Yoga5 HTTP server, a rebuilt bundle, and the existing approved-document/schema boundary. Image `sha256:b09af6749fc0b7ee4c4e85a5cd1485839600b70544a7dde4996405620eafe7cf` contains the tested bundle. npm audit finds zero vulnerabilities. An esbuild-input-derived CycloneDX SBOM enumerates195 actually bundled package versions; Trivy reports zero vulnerabilities in those packages. This does not prove absence of vulnerabilities.

The Debian12.15 image has51 high/critical package findings, representing13 distinct CVEs, all without a published fixed package version in the scanner result. No suppressions were applied. Their deployment disposition is conditional acceptance for the5% canary based on the runtime exposure below, with rescanning required before wider rollout and when vendor fixes appear.

Node's `ldd /usr/local/bin/node` lists only libdl,libstdc++,libm,libgcc_s,libpthread,libc and the ELF loader. None of the high/critical package libraries below is dynamically linked by Node. Only the bundled JS application and Node cluster launcher are started; pg-native remains external and is not installed. The service does not invoke mount/nsenter, archive/terminal/ACL tools, Perl or systemd-homed. HTTP is limited to the exact approved GraphQL query documents, POST-only,100KiB bodies; user-supplied query programs and arbitrary process execution are unavailable. Node uses its bundled TLS/compression implementation rather than these OS GnuTLS/minizip APIs. The image metadata findings must not be interpreted as proof the particular vulnerable code exists or is reachable in this service.

Defense limits: non-root881:70, read-only root, all capabilities dropped, no-new-privileges,128PIDs,2CPUs/4GiB, two1GiB worker heaps, no public container port; only the authenticated origin's approved GraphQL route exposes it. /tmp is64MiB and noexec/nosuid. These controls reduce consequences; they do not replace vendor patches.

| Package | Reported high/critical CVEs | Runtime disposition |
|---|---|---|
| bsdutils | CVE-2026-53613, CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| gzip | CVE-2026-41992 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libacl1 | CVE-2026-54369 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libblkid1 | CVE-2026-53613, CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libgnutls30 | CVE-2026-88647, CVE-2026-88648 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libmount1 | CVE-2026-53613, CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libsmartcols1 | CVE-2026-53613, CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libsystemd0 | CVE-2026-16742 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libtinfo6 | CVE-2025-69720 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libudev1 | CVE-2026-16742 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| libuuid1 | CVE-2026-53613, CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| mount | CVE-2026-53613, CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| ncurses-base | CVE-2025-69720 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| ncurses-bin | CVE-2025-69720 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| perl-base | CVE-2026-9538 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| util-linux | CVE-2026-53613, CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| util-linux-extra | CVE-2026-53613, CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |
| zlib1g | CVE-2023-45853 | Not in Node dynamic linkage; utility/API not invoked by the application. Vendor fix unavailable; retain scan and re-evaluate before widening. |

Evidence is root-private under `/data/ctabone/flybase/software_update/build/public-c6a-canary-20261010/`: `graphql-yoga-scan.json`, `graphql-bundle-scan.json`, `npm-audit-yoga.json`, `graphql-sidecar-parity.json`, `graphql-sidecar-cancel.json`. All16 scientific response hashes match Graviton; both worker DB operations cancel on disconnect and four19MB recovery responses pass.
