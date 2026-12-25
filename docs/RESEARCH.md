# Research sources

URLs behind decisions and claims, with the date they were opened. Sources for the review process itself are in section 1 and section 7 of [`process/REVIEW_ROLES.md`](process/REVIEW_ROLES.md). Older research is in `docs/research_*.md` and `docs/pose-research/`.

## Review-roles setup, 2026-12-25

Pages were read through a fetch tool, some as a stored copy that was days to weeks old. App features are what the makers claim in their listings; no app was installed or tested.

### Law (for the status table in section 0; none of this is legal advice)

| Source | What it says that matters here |
|---|---|
| [GDPR, Regulation (EU) 2016/679](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679) | Recital 18: household exemption, which does not cover the provider. Recital 51: photos are biometric data only when processed to identify a person. Art. 9: a photo can still show health, religion or sex life |
| [EDPB Guidelines 2/2023](https://edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf) | what counts as storing or reading data on a user's device under the ePrivacy Directive, Art. 5(3) |
| [GDPR Art. 25](https://gdpr-info.eu/art-25-gdpr/) and [Art. 35](https://gdpr-info.eu/art-35-gdpr/) | privacy by design; impact assessment for high-risk processing |
| [COPPA rule as amended](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule) (2025) | compliance date for most changes: 22 April 2026 |
| [Peru DS 016-2024-JUS](https://www.congreso.gob.pe/Docs/DGP/DIDP/files/ds_016-2024-jus.pdf) | regulation of Ley 29733; reaches some providers outside Peru |
| [Peru DL 1044](https://www.wipo.int/wipolex/es/text/202203) | Art. 8.4: proof held before a claim runs; Art. 11.2 and 12.2: comparisons |
| [EU Directive 2006/114/EC, Art. 4](https://legislation.gov.uk/eudr/2006/114/article/4/data.pdf) | conditions for comparative advertising |
| [Unfair Commercial Practices Directive, page of the Commission](https://commission.europa.eu/law/law-topic/consumer-protection-law/unfair-commercial-practices-and-price-indication/unfair-commercial-practices-directive_en) | misleading claims towards consumers, with or without a comparison |
| [EU AI Act, Annex III](https://artificialintelligenceact.eu/annex/3/) | list of high-risk uses; a pose score is not named |
| [European Accessibility Act, Directive (EU) 2019/882](https://www.legislation.gov.uk/eudr/2019/882/body/adopted/data.pdf) | covers e-commerce services; micro-enterprises that provide services are exempt |
| [US TAKE IT DOWN Act](https://www.congress.gov/119/plaws/publ12/PLAW-119publ12.htm) and [FTC guidance](https://www.ftc.gov/business-guidance/resources/complying-take-it-down-act) | removal within 48 hours for services that host user content, since 19 May 2026 |

### What users can already choose

| Source | Claimed features |
|---|---|
| [PoseSnap](https://play.google.com/store/apps/details?id=com.samofy.posesnap&hl=en_US) (Android, updated 2026-12-23) | 500+ poses, overlay, live match score, auto-capture |
| [AI Posing](https://play.google.com/store/apps/details?id=com.aiposing.pose&hl=en_US) (Android, updated 2026-09-24) | categorised poses, overlay, match score; 100K+ downloads |
| [Posei](https://apps.apple.com/app/id6763751241) (iPhone) | 200+ poses, overlay, live score, auto-capture |
| [AuraCam](https://play.google.com/store/apps/details?id=com.auracam) (Android, updated 2026-11-28) | 140 poses, overlay, live match meter |
| [AI Pose Coach](https://play.google.com/store/apps/details?id=co.appmerge.aiposecoach) (Android, updated 2026-03-18) | poses, overlay, match score |
| [Miles Flow](https://play.google.com/store/apps/details?id=app.milesflow) (Android, updated 2026-12-08) | 795 poses, overlay, shot lists; no score listed |
| [Unscripted](https://play.google.com/store/apps/details?id=com.unscripted.posing.app&hl=en_US) and [Posica](https://play.google.com/store/apps/details?id=pl.pose.posica) (Android) | large libraries and business tools, 500K+ downloads each; no overlay or score listed |
| [Huawei Pura 90 camera](https://petapixel.com/2026/04/15/new-huawei-smartphone-tells-you-how-to-pose-for-photos/) (2026-04-15) | pose outlines built into the camera, sold in China |

### Need and harm

| Source | What it shows | Limits |
|---|---|---|
| [Posts under one photographer's article](https://neilvn.com/tangents/photographers-becoming-confident-posing-people/) (2014 to 2017), [forum post](https://www.fredmiranda.com/forum/topic/724211/0) (2009), [forum post](https://www.pentaxforums.com/forums/38-photographic-technique/390962-general-learn-pose-models-post4699946.html) (2019) | photographers say that directing poses is hard | anecdotes, and older than the 12 months that G0b asks for |
| [Reviews of a posing app](https://play.google.com/store/apps/details?id=com.vector123.posecamera&hl=en_IN) (2026-10-02) | a subject writes "I have always had problems posing" | one person |
| [How to shoot yourself right with a smartphone?](https://link.springer.com/article/10.1007/s10055-023-00812-0) (2023) | 56 people: the on-screen guide cut attempts (p = .004), but picture quality did not differ (p = .226) | tested framing, not posing |
| [Three reasons why I hate posing](https://fstoppers.com/portraits/three-reasons-why-i-hate-posing-39529) (2014) | some professionals say copying fixed poses looks stiff | opinion; speaks against a strict match score |
| [Image-based sexual abuse in 10 countries](https://arxiv.org/html/2503.04988v1) (2025) | 9.7% of 16,693 adults had images stolen from a device or account | self-report |
| [Yoga injuries, systematic review](https://pmc.ncbi.nlm.nih.gov/articles/PMC3797727) (2013) | 76 cases; advises beginners against advanced postures | yoga, not photo posing |
| [Selfie incidents, review](https://pmc.ncbi.nlm.nih.gov/articles/PMC10568398) (2023) | falls from height are the most common cause of injury in the literature | media reports |

### Engineering

| Source | What it settles |
|---|---|
| [ESLint complexity rule](https://eslint.org/docs/latest/rules/complexity), [Ruff C901](https://docs.astral.sh/ruff/rules/complex-structure/) | both report only when a function is above the limit |
| [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) | how `master` could be protected (follow-up F3) |
