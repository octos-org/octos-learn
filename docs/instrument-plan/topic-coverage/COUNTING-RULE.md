# How the topic count is derived from the tags (frozen 2026-12-03, before any topic was tagged)

The plan (Learn `docs/INSTRUMENT_PLAN.md`, section 5.1) asks one tag per topic: fully, partly, not, or no picture
needed. A topic's teaching note lists between 1 and 6 key pictures, so the tag is derived from the per-picture tags
by this rule, the same for list A (before the geometry drawing component) and list B (with it):

- **no note**: the topic has no teaching note, so it has no key pictures to judge (3 of the 514). Counted apart.
- **no picture needed**: every key picture is `not_picture`.
- **fully**: every key picture that is a picture is `shown`.
- **not**: no key picture that is a picture is `shown` or `part`.
- **partly**: everything else (at least one picture `shown` or `part`, and not all `shown`).

**The headline number** is the topics tagged fully, out of 514, by age band (K-2: start age up to 7; 3-5: 8 to 10;
6-8: 11 to 13) and by domain.

**Two companions, reported beside it every time**, because "every key picture" is a strict test for a topic with 4 or
5 of them:
- the share of key pictures shown: pictures `shown`, out of all key pictures that are pictures;
- the topics with at least one key picture `shown`.

**The check.** A second agent tags 50 topics drawn with a fixed seed (20261203) from the 511 topics that have key
pictures, with the same rules and lists and no sight of the first tags. Reported:
- the share of the 50 topics whose derived tag agrees, for list A and for list B;
- the share of their key pictures whose status agrees, for list A and for list B (`shown`, `part`, `not`,
  `not_picture`).
The first tagger's tags stand; the check only measures. No tag is changed after the check.

**The rule is not changed after tags are seen**, whatever the numbers are.
