# Child sexual abuse material (CSAM) and non-consensual intimate imagery (NCII)

## CSAM — absolute rules

- Do **not** open, download, copy, screenshot, forward or describe the material. The grievance desk never displays CSAM content; the referenced message is hidden from members automatically.
- Do not contact the uploader in a way that tips them off before the authorities are informed.

Steps:
Statutory position: a third-party CSAM report is a removal request under IT Rules r.3(2)(a)(i) proviso (36 hours); the 2-hour limit in r.3(2)(b) applies only when the complainant is the person depicted. Teklozy's **internal** target is 2 hours. The POCSO reporting duty is separate.

1. Within the internal target: confirm the case exists (category `csam`), message is quarantined. Remove via the desk (`remove`) — this snapshots evidence, tombstones the message and marks attachments `preserved` (kept in private storage, not deleted, until evidence retention ends). **Before removal is finalised, place a legal hold** on the uploader (`place_legal_hold`, scope `account`, reason "CSAM report <reference>", ≤ 180 days) so evidence metadata is preserved as required (IT Rules r.3(1)(g)).
2. Suspend the uploader (ban in every club; staff can also disable the auth user in the Supabase dashboard).
3. The designated officer reports as advised by counsel: the POCSO Act ss.19–21 duty to report to the Special Juvenile Police Unit or local police; the National Cybercrime Reporting Portal (https://cybercrime.gov.in). Record the report reference in the case (internal note), never the material.
4. Preserve: message id, uploader account id, timestamps, storage path, case reference. Do not keep copies of the material outside the platform's restricted storage.

## NCII (including morphed / AI-generated images)

1. Within 2 hours of the complaint: verify the complaint concerns the complainant (or someone they represent), remove the content (`remove`), and check for re-uploads of the same file (search by file name / uploader).
2. Apply sanctions per the Guidelines.
3. Tell the complainant what was done; signpost https://cybercrime.gov.in and 1930.
4. Preserve records 180 days (automatic via report/case retention).
