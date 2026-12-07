---
title: Buyer evidence pack
description: What a lab's IT, quality and security people ask before choosing an electronic lab notebook, and where Sheetbase's answers and evidence are.
---

# Buyer evidence pack

Written for the people who sign off a notebook: IT, security, quality and the
head of the lab. Each page says what is true today, what backs it, and what is
not there yet. Nothing here claims that Sheetbase or your lab complies with a
regulation or guideline; that judgement is yours.

| Page                                                        | The question it answers                                                      |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [Single sign-on and directory sync](sso.md)                 | Can people sign in with our identity provider, and be added and removed?     |
| [Security questionnaire](security-questionnaire.md)         | The usual vendor security questions, answered once, with the gaps stated.    |
| [Validation evidence summary](validation-evidence.md)       | What have we tested, what does the validation pack contain, what is missing? |
| [Moving in from another ELN](migrating-from-another-eln.md) | How do we bring our existing notebooks and data across?                      |

## What is not in the pack yet

These need a decision or a third party, not more writing.

- **Reference labs.** No customer or pilot lab has agreed to be named. A buyer
  who asks for one cannot be given one today.
- **Independent assurance.** No penetration test, SOC 2 or ISO 27001 report
  exists. [Security posture](../operations/security.md) says why and what runs
  instead.
- **A restore drill on a customer server.** The drill is built and tested
  ([Recovery](../operations/recovery.md)) and passed against the hosted demo on
  2 December 2026 ([report](../operations/railway-restore-drill.md#results));
  a customer needs their own run.
- **A validation run on a customer install.** The checks ship and run in the
  app; a signed run belongs to the lab that does the validation.
