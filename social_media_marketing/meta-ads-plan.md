# MoodFood: Meta Ads Roadmap (₹5,000, then ₹10,000 a month)

Written 24 Dec 2026. Covers January to March 2027. City: **Bengaluru**.

## Recommendation

| When | Campaign | Goal |
| --- | --- | --- |
| Now, while the app is not public on Play | **Leads**, sending people to the moodfood.fun waitlist | Sign-ups, and learning which message works |
| After the public Play Store launch | **App promotion** (app installs), Android only | Installs that reach a first recommendation |

Run **one campaign with one ad set** at a time. This budget is too small to split.

The Play listing for `com.pank1999.moodfood` returned "not found" on 24 Dec 2026, so install ads cannot run yet.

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

The install range starts from a median Meta cost per install of about ₹24 across 39 India-based apps ([Linkrunner, May–Jul 2026](https://linkrunner.io/tools/cost-per-install-benchmark)). It is not food-specific, and the upper end is our allowance for a new, small account.

Meta usually needs about 50 results a week per ad set to finish its learning phase. In January, ₹140 a day will probably not get there, so expect "Learning limited" and uneven daily numbers. In the install phase, ₹280 a day gets there only if an install costs about ₹39 or less. Judge by the week, not the day.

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
| By 15 Jan | Upload a build with the Meta SDK. Updating the app during or after the test is fine as long as testers stay opted in |
| 18–25 Jan | Expected public release |
| 1 Feb | App install ads start |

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

### Before spending

- [ ] Play listing public, crash reporting on
- [ ] Register the app with Meta and add the Meta SDK (check `react-native-fbsdk-next` works with Expo SDK 57 first), or use a measurement partner
- [ ] Send only: install, app open, sign-up completed, recommendation viewed, order placed
- [ ] **Never send mood, diet, allergy, location or order contents to Meta.** The privacy policy says mood data is not used for advertising outside MoodFood
- [ ] Update the privacy policy, in-app consent, Play Data safety form and advertising ID declaration
- [ ] Email the waitlist the store link first. It is free

### Campaign

App promotion → Android → optimise for installs. Reuse the two best January angles and add one new video. CTA: "Install now".

Check the minimum daily budget Ads Manager shows for this setup. If it is above ₹280, keep a Traffic campaign pointing at the Play listing instead.

## Phase 3: improve (March)

Move to the next step only if the numbers support it.

| Check | Target | If missed |
| --- | --- | --- |
| Cost per install | Under ₹50 | New creatives |
| Installs that view a recommendation | Over 50% | Fix onboarding before buying more installs |
| Users who return on day 7 | Over 10% | Pause ads and fix the product |

If all three pass, try optimising for "recommendation viewed", or widen the area beyond Bengaluru. Stay within ₹10,000.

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
