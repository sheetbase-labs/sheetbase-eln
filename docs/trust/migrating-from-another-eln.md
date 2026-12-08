---
title: Moving in from another ELN
description: Which routes bring existing notebooks and data into Sheetbase, what each one keeps, and what it leaves behind.
---

# Moving in from another ELN

There is no one-click importer for a particular competitor's export, and this
page does not pretend there is. What exists is a standard archive format for
notebooks and a set of file importers for the data. Together they move most of
what a lab needs to keep working; the original system stays the record for
anything they cannot carry.

## Route 1: notebooks as `.eln` archives

`.eln` is the ELN Consortium interchange format (a ZIP holding an RO-Crate).
eLabFTW, Chemotion, openBIS and other systems export it, and Sheetbase both
writes and reads it.

- **How:** open the project, choose **Import from another ELN** and pick the
  `.eln` file (up to 64 MiB). The same import is available to scripts, the
  assistant and agents ([ELN import API](../api/eln-import-api.md)).
- **What arrives:** one **draft** experiment per experiment in the archive, with
  title, tags, the written text and the attached files, plus a closing note
  naming the original identifier so you can trace it back.
- **What does not:** signatures, audit history, and blocks that point at other
  objects (sheets, datasets, charts). Each is listed in the result as a
  warning, so nothing is silently dropped and nothing is faked.
  Entry names that try to escape the archive, encrypted entries and ZIP64 are
  refused.

Imported experiments are drafts with the importing person as author. They are
not signed, and the original signatures are not carried over: in a regulated
lab the old system remains the signed record.

## Route 2: tables from a spreadsheet export

Most systems, Benchling and LabArchives among them, can export registry
entries, inventory, samples and results as CSV or Excel. Sheetbase imports CSV
and XLSX into datasets and registers, with a review step before anything is
written and link columns matched by identifier
([Data in](../api/data-in-api.md#link-columns-in-an-import)). Plate-reader and
other instrument files have their own parsers
([Integrations](../subsystems/integrations.md)).

## Route 3: files and written records

Where a system can only export PDF or Word documents (LabArchives and Benchling
both can), attach them to the matching experiment in Sheetbase as files. They
are kept with their checksum and are found by name, but their text is not
turned into editable notebook content.

## A practical sequence

1. Export a **small project** from the old system in every format it offers.
2. Import it into a throwaway workspace and look at the warnings.
3. Decide per project: import and carry on, or leave it read-only in the old
   system and start fresh here.
4. Keep the old system's export (with its checksums) somewhere safe for as long
   as your records policy requires. An import is a copy, not a replacement
   for the original signed record.

## Not supported

- Benchling's own export bundle, LabArchives' notebook archive and SciNote's
  native project export have no importer. If a lab commits to one of these, the
  importer is a good first piece of paid pilot work, and it should keep
  attached files, which the `.eln` route currently does not.
- Moving signed records with their signatures intact.
