# MoodFood: Meta Ads Roadmap (₹5,000, then ₹10,000 a month)

Written 24 Dec 2026. Covers January to March 2027. City: **Bengaluru**.

## Recommendation

| When | Campaign | Goal |
| --- | --- | --- |
| Now, while the app is not public on Play | **Leads**, sending people to the moodfood.fun waitlist | Sign-ups, and learning which message works |
| After the public Play Store launch | **Traffic** (link clicks) to the Play listing, Android only, no Meta SDK | Installs that reach a first recommendation |

Run **one campaign with one ad set** at a time. This budget is too small to split.

The Play listing for `com.pank1999.moodfood` returned "not found" on 24 Dec 2026, so ads to the listing cannot run yet.

## Budget

Meta adds 18% GST for Indian ad accounts. Both budgets below **include** GST.

| Item | Waitlist phase (January) | App install phase (February, March) |
| --- | --- | --- |
| Total a month | ₹5,000 | ₹10,000 |
| Ad spend after GST | about ₹4,200 | about ₹8,400 |
| Daily budget | ₹140 | ₹280 (₹300 in February, which has 28 days) |
| Account spending limit, reset monthly | ₹4,200 | ₹8,400 |

No agency or paid tools. Creatives are made in-house: phone screen recordings and a founder or friend on camera.

### What to expect

These are planning estimates, not promises.

| Phase | Assumed cost per result | Results a month |
| --- | --- | --- |
| Waitlist sign-ups | ₹30–80 (our assumption, no benchmark found) | 50–140 |
| App installs | ₹25–60 | 140–340 |

The install range is for ads optimised for installs. Ours will optimise for link clicks, so expect the upper end or worse. The range starts from a median Meta cost per install of about ₹24 across 39 India-based apps ([Linkrunner, May–Jul 2026](https://linkrunner.io/tools/cost-per-install-benchmark)). It is not food-specific, and the upper end is our allowance for a new, small account.

Meta usually needs about 50 results a week per ad set to finish its learning phase. In January, ₹140 a day will probably not get there, so expect "Learning limited" and uneven daily numbers. In the install phase the result Meta learns from is a link click, which is cheaper and easier to reach, but a click is not an install. Judge by the week, not the day.

This budget buys learning and first users. It will not produce large growth.

## Targeting

| Setting | Choice |
| --- | --- |
| Location | **Bengaluru**, people living there |
| Age | 18–32 |
| Gender | All |
| Audience | Broad, Advantage+ audience. Suggestions only: food delivery, Swiggy, street food |
| Language of ads | English and Hinglish |
| Placements | Advantage+ placements |
| Devices | Phase 2: Android only |

## Timeline

The Play closed test starts on 25 Dec 2026. Dates after it depend on Google's review.

| Date | Milestone |
| --- | --- |
| 25 Dec | Closed test starts, with 12+ testers opted in (aim for 20+ as a buffer) |
| 4 Jan | Waitlist ads start |
| 7 Jan | 14th day of the closed test |
| 8 Jan | Apply for Play production access (review can take 7 days) |
| 18–25 Jan | Expected public release |
| 1 Feb | Click ads to the Play listing start |

If production access is delayed or refused, keep the waitlist campaign running at ₹5,000 a month until the listing is public.

## Phase 0: setup (24 Dec – 3 Jan)

- [ ] Meta Business portfolio, Facebook page, Instagram professional account, ad account in INR
- [ ] Two-factor login on every admin account
- [ ] Add payment method, GSTIN if you have one, and the spending limit
- [ ] Verify the moodfood.fun domain
- [ ] **Add Meta Pixel to the site** and fire `Lead` only after a successful waitlist sign-up
- [ ] Save `utm_source`, `utm_campaign` and `utm_content` with each sign-up (the site does not capture them today)
- [ ] Update the privacy policy and add a cookie/consent notice before the Pixel goes live. It currently says page views are counted without cookies
- [ ] Ask Swiggy in writing whether we may name Swiggy in paid ads
- [ ] Make 3 videos (below)

## Phase 1: waitlist test (January)

Campaign: Leads → Website → conversion event `Lead`.

| Ad | Angle | Format | Hook | Call to action |
| --- | --- | --- | --- | --- |
| A | Pain | 15 s Reel (reuse `IG-02`) | "40 minutes of scrolling. Same biryani again." | Sign up |
| B | Product demo | 15 s screen recording | "4 taps. 3 dishes. Dinner decided." | Sign up |
| C | Identity | Carousel of the six food houses | "Which food house are you?" | Sign up |

**Main text:** "Can't decide what to eat? Tell MoodFood how you feel and get 3 picks, each with a reason. Join early access."

| Week | Action |
| --- | --- |
| 1 (4–10 Jan) | Launch all 3 ads. Change nothing |
| 2 (11–17 Jan) | Pause an ad that has spent ₹300+ with link click-through under 0.8% |
| 3 (18–24 Jan) | Replace it with a new hook for the best-performing angle |
| 4 (25–31 Jan) | Record cost per sign-up, best angle, age group and placement |

The click-through and cost limits in this plan are our own starting rules. Adjust them after the first month.

If cost per sign-up stays above ₹80, fix the landing page and hook before spending more.

## Phase 2: app installs (from 1 Feb, ₹10,000 a month)

**Decision (30 Dec 2026): no Meta SDK for now.** The app sends nothing to Meta. We buy link clicks to the Play listing and count installs by campaign in Play Console.

### Before spending

- [ ] Play listing public, crash reporting on
- [ ] Create one tagged Play link per ad (below), open each on an Android phone and check it lands on the listing
- [ ] Check that Ads Manager accepts the Play link in a Traffic campaign without a registered app. If not, send clicks to moodfood.fun with a tagged Play button
- [ ] Email the waitlist the store link first. It is free

### Campaign

Traffic → Android only → optimise for link clicks. Reuse the two best January angles and add one new video. CTA: "Download" or "Learn more", whichever Ads Manager offers.

### Tagged links

Put the ad name in `utm_campaign`, so installs can be compared ad by ad:

```
https://play.google.com/store/apps/details?id=com.pank1999.moodfood&referrer=utm_source%3Dmeta%26utm_medium%3Dpaid%26utm_campaign%3Dfeb_pain_v1
```

Change only `feb_pain_v1` for each ad (for example `feb_demo_v1`). Keep the `%3D` and `%26` as they are.

### Measuring

In Play Console, open the store listing acquisition report and break it down by UTM campaign. Cost per install = Ads Manager spend for that ad ÷ installs for its campaign.

- Play Console data arrives a few days late and may hide very small numbers. Judge by the week.
- Installs from people who see the ad and search for the app later are not credited to it.
- Meta cannot optimise for installs this way. Pause an ad with many clicks but few installs.

### When to reconsider the SDK

Add it only if cost per install stays above ₹50 after new creatives and the product targets below are met. It would need privacy policy, consent and Play Data safety changes first. Never send mood, diet, allergy, location or order contents to Meta.

## Phase 3: improve (March)

Move to the next step only if the numbers support it.

| Check | Target | If missed |
| --- | --- | --- |
| Cost per install | Under ₹50 | New creatives |
| Installs that view a recommendation | Over 50% | Fix onboarding before buying more installs |
| Users who return on day 7 | Over 10% | Pause ads and fix the product |

The last two come from our own database for all users, not per ad. If all three pass, widen the area beyond Bengaluru, or reconsider the SDK. Stay within ₹10,000.

## Weekly review (30 minutes, every Monday)

| Week | Spend | Impressions | Link CTR | Results | Cost per result | Best ad | Action |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

Count sign-ups and installs from our own database and Play Console too. Meta's numbers will not match exactly.

## Ad copy rules

- Say **"decide in 90 seconds"**, not "eating in 90 seconds". Delivery takes longer, and the claim could be judged misleading.
- Say "order via Swiggy". No Swiggy logo, nothing implying an official Swiggy app.
- No delivery-time, discount or coupon promises. No "best" or "#1".
- Quote the real number of early-access spots left, or none.
- Show the real app and real dishes.
- Do not say or imply we know the viewer's mood or health ("Feeling depressed?"). Meta rejects ads that assert personal attributes.

## Run organic posts alongside

Follow [week-1-plan.md](week-1-plan.md). Where an organic Reel does clearly better than the others, use it as an ad.
