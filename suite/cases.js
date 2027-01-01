"use strict";

const cases = [];
function group(area, rows) {
  for (const line of rows.trim().split("\n")) {
    const fields = line.split("|");
    if (fields.length !== 7 || fields.slice(0, 6).some(x => !x)) throw Error(line);
    const [id, title, setup, offense, defense, expect, signal] = fields;
    cases.push({id, area, title, setup, offense, defense, expect, signal});
  }
}

group("At the plate", `
take|Called strike|Fresh count. Record the hitter and pitcher slots.|Keep the stick neutral. Do not swing.|Throw one centered pitch.|One strike. Same hitter. No contact or out.|called
miss|Swing and miss|Start with zero strikes.|Swing well before the ball reaches the plate.|Repeat a straight pitch.|Swing registered. Add a strike without a contact or base change.|miss
looking|Strikeout looking|No runners. Establish two called strikes.|Take the third strike.|Repeat the same pitch over the plate.|One out. Credit the pitcher. Advance the batting order once.|looking
swing-k|Strikeout swinging|Establish two strikes first.|Swing early on strike three.|Vary speed. Finish in the zone.|Exactly one strikeout. Reset the count for the next hitter.|swingK
ball|Ball outside|Start at 0–0. Clear the inside lane.|Take. Stay away from the ball.|Bend one pitch outside the zone.|One ball. Hold runners and keep the same batter.|ball
walk|Four-ball walk|Empty bases. Begin with zero balls.|Take each pitch.|Throw four outside pitches. Avoid the hitter.|The batter takes first. No hit or out. One walk per side of the matchup.|walk
hbp|Hit by pitch|Empty bases. Put a hitter near the inside edge.|Take the pitch. Stay in the box.|Curve the ball into the hitter.|Award first and one hit batter. Do not credit a hit or a four-ball walk.|hbp
forced-run|Bases-loaded walk|Load all three bases with walks. Record each slot.|Take four more pitches.|Pitch outside. Do not hit the batter.|One run and one RBI. Only the runner from third scores. Bases stay loaded.|loadedWalk
slap|Uncharged contact|Fresh count. Use a central pitch.|Tap swing once as the ball reaches the front of the plate.|Pitch straight. Field the result.|Record a slap contact with the correct batter and pitcher.|slap
charge|Charged contact|Use the same batter and pitch as the slap control.|Hold swing during the windup. Release at contact.|Repeat the pitch and location.|Record charged contact and a positive charge value.|charge
bunt|Bunt in play|Empty bases. Use a straight pitch.|Square to bunt before release. Run through first.|Charge the ball and throw to first.|The ball stays fair. Score one batter result and no phantom runner.|bunt
sac-bunt|Sacrifice bunt|Walk one runner onto first with no outs.|Bunt toward third. Send the runner.|Retire the batter at first.|Runner advances to second. Record one out and no hit.|sacBunt
foul|Foul with two strikes|Reach two strikes with the bases empty.|Swing late to send the ball outside the line.|Keep fielders off the ball.|The ball drops foul. Keep two strikes and the same batter.|foul
foul-catch|Caught foul ball|One out or fewer. Use a pull hitter.|Pop the ball outside the line.|Catch it before the first bounce.|Credit the catch and one out. Do not replay the pitch.|foulCatch
pull|Pull side|Record stance. Use the same hitter again for opposite field.|Swing early and pull toward the near foul line.|Repeat a neutral pitch.|Contact lands on the pull side for that stance. Check the first fielder.|
opposite|Opposite field|Use the same stance and pitch as the pull test.|Delay contact toward the far foul line.|Repeat pitch location and speed.|The direction reverses relative to the pull control. No slot change.|
single|Single|Empty bases. Choose a gap hitter.|Send a low hit between infielders. Hold at first.|Return the ball to the infield.|One hit and one single. Batter occupies first with no out.|single
double|Double|Empty bases. Choose a fast runner.|Drive into a gap and hold at second.|Relay promptly to second.|One double. The batter reaches second without an error.|double
triple|Triple|Empty bases. Use a fast hitter and a deep gap.|Drive past the outfield. Stop at third.|Relay to third without an intentional miss.|One triple and a runner at third. No home run.|triple
homer|Solo home run|Empty bases. Use a power hitter.|Charge and aim over the fence in fair territory.|Pitch straight. Track the landing.|One home run, one RBI and one run. Clear the bases.|solo
slam|Grand slam|Load the bases with three singles or walks. Keep fewer than two outs.|Charge with the fourth batter and clear the fence.|Offer a centered pitch. Record the pitcher slot.|Four runs and four RBIs. One home run. All four slots score exactly once.|slam
sac-fly|Sacrifice fly|Put a runner on third with fewer than two outs.|Hit a deep fly. Tag and run after the catch.|Catch and throw home.|One catch, one run and one sacrifice fly. No hit.|sacFly
error|Reach on an error|Bases empty. Pick a fielder under pressure.|Drive near the limit of reach. Run to first.|Attempt the play and recover after the misplay.|Rio records an error. The batter reaches without a credited hit.|error
choice|Fielder’s choice|Runner on first. No outs.|Hit a grounder. Run through first.|Take the lead out at second only.|Runner from first out. Batter safe at first. No single.|choice
`);

group("Pitching and stars", `
curve|Curve pitch|Note the pitcher's team and slot.|Take a breaking pitch.|Bend the ball across the plate.|Rio records Curve. Check the observed direction and count.|curve
fast|Charged pitch|Same pitcher as the curve test.|Take the pitch.|Charge the throw and release over the plate.|Rio records Charge. Check pitch speed and stamina against the control.|fast
change|Changeup|Record the previous pitch speed.|Delay the swing.|Throw a changeup to the same location.|Identify ChangeUp. Check the speed change and batter timing.|change
perfect|Perfect charge|Use a pitcher with enough stamina.|Take the pitch.|Release at the perfect charge cue.|The charge marker and decoded pitch agree.|perfect
star-pitch|Star pitch|Enable stars. Confirm enough team stars before the pitch.|Take it. Record the strike zone.|Use the pitcher's star input and throw.|Star flag set. Debit the pitching team once. Show the correct pitcher.|starPitch
star-hit|Star hit|Enable stars. Fund a non-captain hitter. Note the star balance.|Activate a star swing and reach safely on contact.|Offer a centered pitch and play the ball normally.|Star swing, contact and a credited hit for that slot. Check stars spent.|starHit
star-miss|Missed star swing|Fund a star swing. Record the balance.|Use the star command and miss.|Throw outside the swing window.|Show the attempt. Reconcile the star balance and no hit.|starMiss
captain-bat|Captain star swing|Select the target as captain. Fund the full move.|Use the captain move. Connect on a straight pitch.|Field through the effect.|Verify the named effect, ball path, star debit and correct slot.|
captain-arm|Captain star pitch|Select the target as pitching captain. Fund the full move.|Take the pitch and watch the special effect.|Trigger the captain pitch.|Verify the signature pitch and cost. A charge alone is insufficient.|
no-stars|Unavailable star move|Use a team with insufficient stars.|Try the star command.|Serve a regular pitch.|No special effect or negative balance. Credit the ordinary result once.|
star-chance|Star chance|Wait for the visible chance indicator. Note both balances.|Play for a fair hit.|Try to retire the batter.|Credit the chance to the actual winner once. Clear the prompt.|
fatigue|Tired pitcher|Start a low-stamina pitcher. Set a pitch budget.|Foul off pitches until the cue appears.|Stay in until the tired cue. Then change pitchers.|Track stamina and tired state on the old slot. New pitcher owns the next pitch.|
relief|Mid-count relief|Reach 1–1. Record two different slots.|Take a pitch before and after the switch.|Swap the pitcher with an eligible fielder in the menu.|Preserve the count. The next pitch belongs to the incoming slot.|relief
hand|Pitching handedness|Use two copies with opposite pitching hands.|Keep the same batting stance.|Pitch once with each copy after a legal swap.|Release sides mirror. Slot and handedness match both reports.|
`);

group("Running the bases", `
advance|Advance on a hit|Walk a runner onto first. Record the slot.|Single to the outfield and send the runner to third.|Throw behind the runner to second.|Original runner safe on third. New hitter on first. No duplicate runner.|advance
hold|Hold one runner|Put runners at first and second.|Hit through the infield. Stop the lead runner at third.|Return the ball to the cutoff.|Bases loaded with three distinct slots. No unwanted extra base.|hold
steal|Steal second|Runner on first. Second empty.|Break for second on the pitch. Take the pitch.|Throw from the catcher to second.|One successful steal. Credit the runner. Preserve the plate appearance.|steal
caught-steal|Caught stealing|Use a slower runner at first.|Break late for second. Do not swing.|Make the catcher throw immediately.|Tag at second. Remove the runner and add one out. No hit.|caughtSteal
double-steal|Double steal|First and second occupied. Third empty.|Send both runners on one pitch.|Throw to the lead base.|Resolve both runners separately. Check outs and occupancy for each slot.|doubleSteal
pickoff|Pickoff attempt|Put a runner at first and take a lead.|Return before the throw or let the tag land as planned.|Attempt the pickoff before delivery if the mode permits it.|Record safe or out. No extra pitch. Mark unavailable modes blocked.|
pickle-safe|Rundown with escape|Single. Leave first base open behind the runner.|Start for second. Reverse twice between the bases. Get back safely.|Throw ahead to second and back to first. Chase without a tag.|See two changes of direction and two throws. One safe runner. No extra out.|
pickle-out|Rundown with tag|Put a runner on first. Leave second open.|Break for second and reverse twice. Stay between bases for the tag.|Throw across the gap twice. Close the distance and tag.|See the exchanges. Charge one tag out to the original slot. No ghost runner.|tag
tag-up|Tag up safely|Runner on second. Zero outs.|Stay until the catch. Then take third.|Catch a deep fly and throw to third.|Record a catch. The original runner advances one base after the catch.|tagUp
appeal|Retire a runner off the bag|Runner on first. Zero outs.|Leave before a fly is caught. Do not retouch in time.|Catch and throw to first before the runner returns.|Catch and return out on two different slots.|forceBack
home-tag|Tag at home|Runner at third. Set one out.|Break on a short fair ball.|Throw to the plate and tag without a force.|Runner out at home. No run. Verify the tag on screen.|homeTag
slide|Slide into a base|Put a runner at first. Set a close play.|Advance on a shallow hit and slide into second.|Throw to the arriving runner.|See slide, possession and safe or out call. Resolve the same slot once.|
score-two|Two runs on one hit|Runners on second and third.|Drive a gap hit. Send both home.|Attempt a relay home.|Two runs and two RBIs. Each runner crosses once.|twoRbi
force-third|Third out cancels a run|Bases loaded and two outs.|Hit a ground ball. Send the lead runner.|Make a force at first or second.|No run on the third-out force. Check the next half and line score.|thirdForce
`);

group("Fielding and throws", `
ground|Ground out at first|Empty bases. Set a shortstop target.|Hit on the ground toward short.|Field cleanly and throw directly to first.|One force. Check the first fielder and the out at first.|ground
fly|Fly out|Empty bases.|Loft a medium fly to center.|Settle under it and catch without jumping.|Record a clean catch for the center fielder. One out.|fly
liner|Line drive catch|Position an infielder on the pull side.|Drive a low liner at that fielder.|Catch before the ball bounces.|One caught line drive and one out.|line
double-play|Ground-ball double play|Walk one runner onto first with no outs.|Hit a grounder to short. Send both runners.|Force second and complete the relay to first.|Two distinct outs on one ground ball. Clear the original runner and batter.|dp
triple-play|Triple play|First and second occupied. No outs.|Send both runners on a liner.|Catch and return to both bases before the runners.|Three distinct outs in one play. No run or fourth out.|tp
relay|Outfield relay|Fast runner at first.|Drive the gap and head for home.|Use a cutoff and relay to the plate.|See both throws and the receiving slots. Resolve the runner once.|
dive|Diving catch|Play a shallow outfielder.|Drop a short fly in front of the target.|Dive forward just before the ball lands.|Catch before the bounce. Check recovery and the correct fielder.|
roll|Fielder roll and recovery|Use a fielder and angle that produce a rolling recovery.|Place a low ball just outside normal reach.|Commit to the moving catch. Let the roll finish and throw.|See the full roll, possession and recovery. A slide marker alone is insufficient.|
roll-ball|Rolling ball pickup|Use a clear section of grass.|Send a ground ball past an infielder.|Intercept the rolling ball and throw to the cutoff.|The ball slows, stays on the ground and enters one glove. No free pickup through a wall.|
switch|Manual fielder selection|Two fielders can reach a gap ball.|Aim into the gap.|Switch once before contact with the glove. Throw with the selected fielder.|Possession, selected marker and throwing slot agree. No frozen fielder.|
bobble|Bobble and recover|Choose a hard-hit ball on the edge of reach.|Run through first on contact.|Attempt the stop. Recover and throw after a bobble.|Record the first touch and recovery separately. Do not count a false catch.|bobble
good-link|Positive chemistry throw|Use a documented positive chemistry pair.|Send the runner from second.|Relay through both members of the pair.|Check the visible throw effect and time to receipt against a neutral control.|
bad-link|Negative chemistry throw|Use a negative pair and the same distance as a neutral pair.|Repeat the same advance.|Throw between the pair.|Check the penalty against the neutral control. Record distance and receipt times.|
`);

group("Character abilities", `
wall-splat|Wall collision|Select a wall-splat fielder in the outfield.|Drive deep into the selected wall panel.|Run into the wall and recover.|See the collision and recovery. No wall jump, clamber or clipping.|
wall-jump|Jump off the wall|Use an eligible outfielder. Name the wall panel.|Hit a high drive just above the wall.|Run to the wall. Trigger the jump as the ball arrives.|See push-off, glove height, catch or miss, landing and recovery. Check the fielder slot.|wall
climb|Wall climb|Use a clamber fielder on a reachable panel.|Hit high toward the panel.|Approach the wall and climb toward the ball.|See ascent, top reach and return. Check the catch ruling. A jump alone is insufficient.|
sliding-catch|Sliding catch|Use a sliding catcher in shallow outfield.|Hit just in front of the target.|Slide forward for the catch.|Observe the slide before the bounce and one catch. Check the action field.|sliding
laser|Laser throw|Use a laser outfielder. Put a runner at second.|Send the runner on a single.|Throw directly home with the target.|See the fast throw effect and correct receiver. Compare to a normal throw.|
quick-throw|Quick throw|Use the target at short. Place a normal fielder in the control.|Hit a soft grounder.|Throw to first immediately after pickup.|Compare release delay against the control. Check the out or safe ruling.|
super-jump|Super jump|Use a high-jump fielder away from walls.|Hit just above normal reach.|Jump directly up under the ball.|Compare reach with a normal jump. Check possession and landing.|
magic|Magical catch|Use a magical catcher. Mark a reachable gap.|Send a liner beside the target.|Trigger the extended catch.|Observe the effect and the correct glove owner. No second possession.|
tongue|Tongue catch|Use a tongue catcher away from the wall.|Hit to the edge of glove range.|Extend toward the flight path.|Verify extension, ball return and possession on the correct slot.|
suction|Suction catch|Select a suction fielder.|Drive just outside normal glove range.|Trigger the special catch.|See the ball drawn in and one possession. No duplicate out.|
super-catch|Super catch|Target a super catcher. Use hard contact.|Drive a hard liner at the target.|Attempt the special catch.|Verify possession and recovery against the ordinary control.|
ball-dash|Dash with the ball|Put a ball-dash fielder near second.|Advance from first.|Collect the ball and sprint toward the runner.|See the carrier dash with possession. Check the tag and recovery.|
body-check|Runner body check|Use the target as a runner at third.|Charge the plate on contact.|Set up a contested catch and tag.|Check collision, possession, safe or out and exactly one scoring decision.|
super-curve|Curve after contact|Use a super-curve hitter. Record the normal control.|Hit a high fly. Match contact quality and launch angle.|Keep delivery and handedness fixed.|Compare sideways travel after contact. Separate this effect from pitch movement.|
ability-off|Ineligible ability control|Select a character without the tested ability in this ruleset.|Repeat the positive case location.|Use the same input and timing.|Only the ordinary move occurs. Record the negative control separately.|
`);

group("Players and presentation", `
two-dk|Duplicate hitters|Use two copies in adjacent batting positions. Assign distinct looks.|Single with the first. Drive in the first with the second.|Serve hittable pitches. Keep both slots visible.|Two different slots own the hit, run and RBI as appropriate. Inspect both uniforms.|
swap|Pitcher and second base|Two same-character slots at pitcher and second. Record both slots.|Take two strikes and a third pitch after the swap.|After pitch two swap pitcher and second base. Resume normally.|Compare the pitch owner, field map and PRSH at pitch start and end. Flag even a one-update lag.|relief
reorder|Batting order change|Save a pregame order with two duplicates.|Move one duplicate up and the other down before play. Bat with both.|Check the other client before the first delivery.|Order changes. Looks, captain and stats follow the intended slots.|
defense|Non-pitcher exchange|Two identical characters at short and third.|Hit toward the new shortstop after resume.|Swap short and third in the pause menu. Make the play.|Both roles move. Pitcher does not move. Check the next start and end.|
runners|Identical runners|Put two duplicate batters first in the order.|Reach with both. Send only the lead runner.|Throw to the lead base.|Match runner IDs, diamonds and the final outs. Identical names alone cannot prove identity.|
both-captains|Matching captains|Use the same character as both captains.|Bat with the captain on the selected side.|Pitch or field with the other captain.|Keep opposite clubs, looks, stars and captain flags separate.|
uniform|Team and player layers|Pick two duplicates with different numbers. Enable both team kits.|Show each hitter, runner and close-up.|Show each fielder and the distant model.|Correct jersey and individual details in every role. No fallback or swapped textures.|
custom|Added character|Pair a custom model with its unmodified counterpart.|Bat, advance and return to the bench.|Inspect fielding, pitching and transitions.|Model, animation, scale, textures and portrait agree. Preserve the other character.|
starred|Superstar toggle|Record two same-character slots. Enable Superstar on one eligible non-pitcher.|Bat with both slots.|Check both on defense.|Only the chosen player receives the effect. No equipment or stats spillover.|
`);

group("Parks and collision", `
wall-low|Below the changed fence|Pin stock and edited park versions. Mark a panel and height.|Repeat a drive below both wall tops.|Track the bounce and retrieve the ball.|Video or trajectory samples show contact at the new plane. The ball remains live.|
wall-high|Clear the new fence|Record the revised wall height and target panel.|Repeat a drive above the taller top.|Track the flight without intervention.|One home run in each park. No invisible wall or duplicate score.|homer
wall-band|Raised wall threshold|Pick a flight above the old top and below the new top.|Match the launch in both versions.|Do not intercept before impact.|Stock clears. Edited wall rebounds. Verify collision and scoring separately.|
wall-distance|Fence distance|Mark the original and edited positions on one flight line.|Drive through the changed distance interval.|Follow the ball to first contact.|Collision moves to the intended boundary. Compare the landing and score.|
corner|Panel seam|Name two adjacent edited panels.|Drive into the seam from each side.|Retrieve both rebounds.|No clipping, sticking or double collision. Check both normals.|
pole|Foul pole boundary|Pick a pole. Repeat on each side of the line.|Pull high drives just fair and just foul.|Leave both balls untouched.|Fair and foul calls follow the boundary. Check the count, score and camera.|
wall-neighbor|Unedited wall control|Choose an adjacent untouched section.|Send the same drive in stock and edited versions.|Track the first wall contact.|Collision and ruling agree outside the changed area.|
ground-double|Ground-rule double|Select a park where a fair bounce can leave play.|Bounce a drive over the boundary.|Let the ball cross after the bounce.|Two bases awarded under the park rule. No home run.|groundDouble
hazard|Hazard interaction|Record a hazard and the intended rule for this build.|Aim at the active hazard.|Approach the interaction with the named fielder.|Check onset, duration, recovery and score on both sides.|
hazard-off|Removed obstacle|Choose the same path in stock and a park with the obstacle removed.|Drive through the old obstacle position.|Run across the former collision volume.|Only the control triggers the obstacle. No invisible collision or slowdown.|
park-look|Park appearance|Load the same stadium slot with the selected pack on both peers.|Check the batter camera, backdrop and foul line.|Check fielding, replay and distant views.|No missing textures or seams. Confirm geometry and play remain unchanged for a texture-only pack.|
park-switch|Change parks|Use two consecutive games with different stadium IDs.|Load the second park and take one pitch.|Confirm stadium and field size before pitching.|Both clients and PRSH identify the second park. No stale background or collision.|
`);

group("Score and broadcast", `
scoreless|Scoreless half|Empty bases. Start with zero outs.|Take strikeouts to end the half.|Throw strikes. Report outs after each hitter.|Three legal outs. Switch sides once. No run, stranded runner or fourth out.|quiet
count|Live count|Both PRSH feeds live at 0–0.|Take one ball and one strike. Foul the next pitch.|Vary location and allow time for the count to update.|Compare each new count on both boards. Record lag in pitch phases.|
bases|Bases on both boards|Begin empty with distinct runners.|Reach first and advance until all bases are occupied.|Hold runners. Then finish the inning.|Both overlays fill and clear the correct bases. Compare names and slots where available.|
score|Live scoring|Note the inning total and both scores.|Score at least one runner on a hit.|Make a normal play and return the ball.|Both clients, PRSH and OBS add the same runs once. Verify on the next pitch.|score
card|Batter and pitcher cards|Choose two similar players with different totals.|Finish a turn and advance to the next hitter.|Change the pitcher between batters.|Actual OBS pixels show current names, slots, portraits and independent stats.|
layout|Full broadcast scene|Open both local scenes. Use a test roster with long names.|Cycle through two hitters and reach base.|Make a play that changes the count and outs.|Game pixels, lineups, positions, cards, score and last play update. No black frame, overlap or desktop.|
helper-reload|Restart Stream Helper|Reach with a runner. Hold before the next pitch.|Stay on base while one local helper restarts.|Deliver once both boards reconnect.|Recover the same game, inning, runner and count. No duplicate event or stale board.|
inning|Inning change|Put two outs on the board with a runner on first.|Take the final out.|Complete the out, then take one pitch in the new half.|Outs, bases and count reset. Batting team flips. Keep score and order.|changeHalf
`);

group("Finish and lifecycle", `
away-win|Away win|Arrange an away lead going into bottom three.|Retire without tying.|Get the third out without surrendering the lead.|Both final files record the away win. Verify last batter, winning team and postgame overlay.|awayWin
skip-bottom|Home lead after the top|Give the home team a lead before top three.|Stay behind through the third out.|Finish the top with the lead intact.|Game ends after top three. No invented bottom or pitch. Verify winning side.|skip
walkoff|Walk-off hit|Enter bottom three tied. Put the winning runner on third.|Drive a single and score the winning runner.|Attempt the play at home.|End immediately. Count the winning run and final batter once. Check both reports.|walkoff
extras|Tied regulation|Enable extras. Arrange a tie before bottom three ends.|Complete the half while tied.|Hold the score level.|The fourth starts with the right batting order and rest state. Run separately with an extra-inning budget.|extras
tie|Draw at limit|Use a mode that ends tied at the limit.|Keep the score tied at the last out.|Record the final out.|Both sides display a draw without an invented winner. Check final and postgame states.|draw
mercy|Early finish|Confirm the active mercy rule and threshold.|Reach the required lead in a legal inning.|Complete the rule trigger.|Stop exactly at the configured condition. Confirm final totals and skipped halves.|
`);

group("Separate checks", `
profiles|Private lobby readiness|Confirm stock or modified build, disc, mode and park fingerprints offline.|Verify controller ownership and both rosters.|Host privately with normal integrity checks. Check the joiner settings.|All fingerprints agree before launch. No public listing, account data in logs or league credit.|
mismatch|Content mismatch|Prepare unequal pack fingerprints. Stay outside the game.|Submit the test pair to the preflight check.|Inspect the rejection before connecting.|Block the mismatch. Show which artifact differs. Do not start mismatched clients.|
sync|Two-client event agreement|Save both final reports for a separately planned game.|Identify each completed event in order.|Check all slots, counts, runners, results and the final score on both sides.|Report the first mismatch. Matching scores alone do not prove sync.|
reset|Native reset|Create a disposable offline session. Reach base.|Invoke reset between pitches.|Play a fresh plate appearance after reset.|New game ID and fresh stars, positions and counters. No credit for the abandoned game.|
quit|Interrupted game|Choose an offline test with one completed play.|Exit before a legal finish.|Inspect output classifications and both overlays.|Flag quit or interruption. Do not import as a win, loss or valid shortened game.|
resume|Resume from HUD|Use a local resumable test after a hit.|Restore and take a pitch.|Verify restored positions and runner slots.|Mark the resumed game separately. Do not grant new scheduled credit.|
disconnect|Disconnect and recover|Use a dedicated private test with no league credit.|Leave the test lobby midgame.|Close the session and inspect partial files.|Flag interruption on both sides. No false final or stale live board on restart.|
replay|Replay suppression|Enable highlight replays and pick a scoring play.|Let one replay finish. Skip a second replay.|Compare event numbers around both transitions.|No second pitch, hit, RBI or position credit during replay.|
reload|Module reload|Use an offline instrumented build. Plan two consecutive starts.|Change lineups between games.|Check module load and the first pitch of each game.|Observe fresh state, valid callback addresses and one assignment per occupied slot.|
parity|Stock versus modified|Pin a short input recording, disc revision, mode and roster.|Play the stock control first.|Replay with one Gecko or REL change only.|Compare gameplay data and documented intended differences. Stop at the first unexplained difference.|
perf|Performance budget|Fix backend, machine, frame cap and the same short input recording.|Record a stock run after warm-up.|Repeat for the mod and compare matched windows.|Report median and slow frames, memory and drops. Keep null and rendered results separate.|
trade|Trade and history|Use a disposable league and an existing game.|Trade a player for one of equal roster cost. Rebuild both uniforms.|Import the next game into the same test league.|One permanent ID retains prior stats. New team receives only new team credit.|
import|Duplicate import|Use two verified reports from the same scheduled fixture.|Import once. Repeat with both files renamed.|Check standings and player totals after each attempt.|One scheduled game. No duplicate player, team or series credit.|
practice|Practice exclusion|Use an unscheduled short game.|Offer the completed report to a test league.|Inspect the credit decision.|Keep practice separate from league records even if scores agree.|
`);

const presets = {
  "Runner calibration": ["looking","charge","walk","take","charge",null],
  "Contact and defense": ["slap","charge","single","double-play","fly","scoreless"],
  "Runners and tags": ["steal","caught-steal","pickle-safe","pickle-out","home-tag","tag-up"],
  "Score a run": ["single","advance","forced-run","slam","score","sac-fly"],
  "Stars and pitching": ["star-hit","star-pitch","hbp","captain-bat","relief","star-miss"],
  "Two copies": ["swap","two-dk","runners","defense","uniform","card"],
  "At the fence": ["wall-low","wall-band","wall-high","corner","wall-neighbor","wall-distance"],
  "Fielding moves": ["wall-jump","climb","roll","sliding-catch","roll-ball","dive"],
  "Two broadcasts": ["layout","count","bases","inning","score","card"],
  "Quick control": ["take","miss","walk","hbp","looking",null],
};
const rules = {
  "away-win":[5], "skip-bottom":[4], walkoff:[5], extras:[5], tie:[5],
  inning:[0,1,2,3], "park-switch":[0], reorder:[0,1]
};
const abilities = ["wall-splat","wall-jump","climb","sliding-catch","laser","quick-throw",
  "super-jump","magic","tongue","suction","super-catch","ball-dash","body-check","super-curve"];
const library = {cases, presets, rules, abilities};
if (typeof module !== "undefined") module.exports = library;
