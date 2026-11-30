import test from 'node:test';
import assert from 'node:assert/strict';
import * as sample from '../app/js/data/sample.js';
import { abs, hm, WEEK_START_UTC } from '../app/js/engine/time.js';
import {
  tripStatus, daysUntil, nights, tripDays, openItems, stopOn, legsOn, nextLeg, stopAverage, tripFavourite,
  validateTrip, importPlan, applyImport, timeline, currentTrip, fmtIso, fmtSpan, fmtClock, isIso, addDays, isoOf,
} from '../app/js/engine/trips.js';
import { brief, childDay } from '../app/js/engine/brief.js';
import { ask } from '../app/js/engine/ask.js';
import { deriveKey, encryptWith, decryptWith } from '../app/js/names.js';

const dayToIso = (day) => isoOf(WEEK_START_UTC + day * 86400000);
const trip = () => ({
  id: 't1', rev: 3, title: 'A test trip', from: '2027-03-10', to: '2027-03-15', people: ['H', 'K', 'A1', 'A2'],
  stops: [
    { id: 'a', place: 'First town', from: '2027-03-10', to: '2027-03-12', stay: 'An inn', status: 'paid' },
    { id: 'b', place: 'Second town', from: '2027-03-12', to: '2027-03-15', stay: '', status: 'open' },
  ],
  legs: [
    { id: 'l1', date: '2027-03-10', time: '21:00', kind: 'flight', what: 'Fly out', status: 'paid' },
    { id: 'l2', date: '2027-03-12', time: '09:30', kind: 'train', what: 'Train between towns', status: 'booked' },
    { id: 'l3', date: '2027-03-15', time: '15:45', kind: 'flight', what: 'Fly home', status: 'paid' },
  ],
  open: [{ id: 'o1', what: 'Buy gloves', done: false }, { id: 'o2', what: 'Print tickets', done: true }],
  links: [], memories: [], ratings: { a: { H: 4, K: 5 }, b: { H: 3 } },
});
const household = (over = {}) => ({
  members: sample.createMembers(), cars: sample.createCars(), contracts: sample.createContracts(), commitments: sample.createCommitments(),
  triage: [], rota: sample.createRota(), dinner: sample.createDinner(), tasks: [], routines: [], routinesDeclined: [], later: [], swaps: {}, log: sample.createLog(),
  expiries: [], adventures: { sample: false, quests: [], places: [], trips: [trip()] }, checkins: [], watches: [], now: abs(0, hm(12, 40)), ...over,
});

test('dates: valid days, spans and clock times read as the portal writes them', () => {
  assert.equal(isIso('2026-12-02'), true);
  assert.equal(isIso('2026-02-30'), false);
  assert.equal(isIso('2 Dec'), false);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(fmtIso('2026-12-02'), 'Wed 2 Dec');
  assert.equal(fmtSpan('2026-12-02', '2026-12-16'), '2 to 16 Dec 2026');
  assert.equal(fmtSpan('2026-11-28', '2026-12-03'), '28 Nov to 3 Dec 2026');
  assert.equal(fmtClock('21:00'), '9pm');
  assert.equal(fmtClock('00:30'), '12:30am');
  assert.equal(fmtClock('13:02'), '1:02pm');
});

test('a trip is planned, then under way, then done', () => {
  const t = trip();
  assert.equal(tripStatus(t, '2027-03-09'), 'planned');
  assert.equal(tripStatus(t, '2027-03-10'), 'underway');
  assert.equal(tripStatus(t, '2027-03-15'), 'underway');
  assert.equal(tripStatus(t, '2027-03-16'), 'done');
  assert.equal(daysUntil(t, '2027-03-08'), 2);
  assert.equal(tripDays(t).length, 6);
  assert.equal(nights(t.stops[1]), 3);
});

test('what is open counts unbooked stays as well as things to do', () => {
  const open = openItems(trip());
  assert.equal(open.length, 2);
  assert.match(open[0].what, /somewhere to stay: Second town/);
  assert.equal(open[1].what, 'Buy gloves');
});

test('where we sleep, and the journeys of a day', () => {
  const t = trip();
  assert.equal(stopOn(t, '2027-03-11').place, 'First town');
  assert.equal(stopOn(t, '2027-03-12').place, 'Second town');
  assert.equal(stopOn(t, '2027-03-15').place, 'Second town');
  assert.equal(legsOn(t, '2027-03-12')[0].what, 'Train between towns');
  assert.equal(nextLeg(t, '2027-03-13').what, 'Fly home');
  assert.equal(nextLeg(t, '2027-03-16'), null);
});

test('ratings give each stop an average and the trip a favourite', () => {
  const t = trip();
  assert.equal(stopAverage(t, 'a'), 4.5);
  assert.equal(tripFavourite(t).place, 'First town');
  assert.equal(stopAverage({ ratings: {} }, 'a'), null);
});

test('a trip file is refused if it carries a booking reference, a PIN or a name', () => {
  assert.deepEqual(validateTrip(trip()), []);
  const withRef = trip(); withRef.stops[0].ref = 'ABC123';
  assert.match(validateTrip(withRef)[0], /booking references/);
  const withPin = trip(); withPin.legs[0].pin = '0000';
  assert.equal(validateTrip(withPin).length, 1);
  const named = trip(); named.people = ['H', 'Somebody'];
  assert.match(validateTrip(named)[0], /codes/);
  const backwards = trip(); backwards.to = '2027-03-01';
  assert.match(validateTrip(backwards)[0], /ends before/);
  assert.equal(validateTrip(null)[0], 'This is not a trip.');
  for (const t of sample.createAdventures().trips) assert.deepEqual(validateTrip(t), []);
});

test('opening a file never replaces silently: new, newer, same and older are told apart', () => {
  const mine = [trip()];
  assert.equal(importPlan([], trip()).action, 'add');
  assert.equal(importPlan(mine, { ...trip(), rev: 4 }).action, 'replace');
  assert.equal(importPlan(mine, trip()).action, 'same');
  assert.equal(importPlan(mine, { ...trip(), rev: 1 }).action, 'older');
  const after = applyImport([...mine, { ...trip(), id: 't0', from: '2026-01-01', to: '2026-01-02' }], { ...trip(), rev: 4, title: 'Renamed' });
  assert.deepEqual(after.map((t) => t.id), ['t0', 't1']);
  assert.equal(after[1].title, 'Renamed');
});

test('the timeline holds finished trips, quest stops and places, newest first', () => {
  const adv = sample.createAdventures();
  const before = timeline(adv, '2026-11-23', dayToIso);
  assert.equal(before.some((e) => e.id === 'trip-sample-hills'), false, 'a trip ahead is not history yet');
  assert.equal(before.find((e) => e.kind === 'trip').id, 'trip-sample-sea');
  assert.match(before.find((e) => e.kind === 'trip').line, /Favourite: A fishing village/);
  const after = timeline(adv, '2026-12-20', dayToIso);
  assert.equal(after[0].id, 'trip-sample-hills');
  for (let i = 1; i < after.length; i += 1) assert.ok(after[i - 1].date >= after[i].date);
  assert.equal(after.filter((e) => e.kind === 'quest').length, 4);
  assert.equal(currentTrip(adv, '2026-11-23').id, 'trip-sample-hills');
  assert.equal(currentTrip(adv, '2027-01-01'), null);
});

test('Home: a trip close by asks for attention, and says when you leave', () => {
  const far = brief(household({ today: '2027-02-01' }), 'H');
  assert.equal(far.cards.some((c) => c.kind === 'trip'), false, 'more than a fortnight away is quiet');
  const near = brief(household({ today: '2027-03-08' }), 'H').cards.find((c) => c.kind === 'trip');
  assert.match(near.title, /A test trip in 2 days/);
  assert.match(near.body, /2 still open/);
  assert.match(near.why, /Wed 10 Mar at 9pm/);
  assert.equal(near.rank, 66);
  assert.equal(brief(household({ today: '2027-03-08' }), 'A1').cards.some((c) => c.kind === 'trip'), false, 'planning is not a child\'s job');
});

test('Home: during a trip, today leads with the stop and the next journey, for children too', () => {
  const card = brief(household({ today: '2027-03-12' }), 'K').cards.find((c) => c.kind === 'trip');
  assert.equal(card.title, 'Today: Second town');
  assert.match(card.body, /9:30am: Train between towns/);
  assert.match(card.why, /Day 3 of 6/);
  const lines = childDay(household({ today: '2027-03-11' }), 'A2');
  assert.match(lines[0].text, /Today you are in First town. Tonight: An inn/);
  assert.equal(childDay(household({ today: '2027-02-01' }), 'A2').some((l) => /you are in/.test(l.text)), false);
});

test('the ask box answers when we leave and what is still to book', () => {
  const s = household({ today: '2027-03-08' });
  const when = ask('when do we leave?', s, 'H');
  assert.match(when.text, /You leave on Wed 10 Mar at 9pm, in 2 days/);
  const open = ask('what is still to book', s, 'H');
  assert.equal(open.bullets.length, 2);
  assert.equal(ask('when do we leave', household({ adventures: { quests: [], places: [], trips: [] } }), 'H').text.startsWith('There is no trip ahead'), true);
  assert.equal(ask('who collects today', s, 'H').kind, 'answer', 'older questions still work');
});

test('a family file made on one device opens on another that holds the same key, and not otherwise', async () => {
  const salt = new Uint8Array(16).fill(7);
  const a = await deriveKey('not-the-real-code', salt, 1000);
  const b = await deriveKey('not-the-real-code', salt, 1000);
  const stranger = await deriveKey('another-code', salt, 1000);
  const box = await encryptWith(a, trip());
  assert.equal(JSON.stringify(box).includes('First town'), false, 'nothing readable in the file');
  assert.deepEqual(await decryptWith(b, box), trip());
  await assert.rejects(() => decryptWith(stranger, box));
});

// The family's real calendar.
import { dayOfInstant, addDay, toInstant, clockOf, time24, dayLabel, weekOf, byDay, clashes, nextFor } from '../app/js/engine/cal.js';

test('calendar: days and times are Singapore days and times', () => {
  assert.equal(dayOfInstant('2027-01-06T16:30:00.000Z'), '2027-01-07', 'half past midnight in Singapore is the next day');
  assert.equal(toInstant('2027-01-07', '00:30'), '2027-01-07T00:30:00+08:00');
  assert.equal(clockOf('2027-01-06T07:00:00.000Z'), '3pm');
  assert.equal(clockOf('2027-01-06T16:30:00.000Z'), '12:30am');
  assert.equal(time24('2027-01-06T07:05:00.000Z'), '15:05');
  assert.equal(addDay('2026-12-31', 1), '2027-01-01');
  assert.equal(dayLabel('2027-01-06', '2027-01-06'), 'Today, 6 Jan');
  assert.equal(dayLabel('2027-01-07', '2027-01-06'), 'Tomorrow, 7 Jan');
  assert.equal(dayLabel('2027-01-09', '2027-01-06'), 'Saturday, 9 Jan');
  assert.equal(weekOf('2026-12-29').at(-1), '2027-01-04');
});

test('calendar: entries sit under their day, and a person double booked is named', () => {
  const e = (id, title, start, end, people) => ({ id, title, startsAt: toInstant('2027-01-07', start), endsAt: end ? toInstant('2027-01-07', end) : null, people });
  const list = [e('b', 'Piano', '16:00', '17:00', ['A2', 'K']), e('a', 'Dentist', '16:30', '17:15', ['K']), e('c', 'Football', '16:00', '18:00', ['A1']), e('d', 'Call', '17:15', null, ['K'])];
  const days = byDay(list, ['2027-01-07', '2027-01-08']);
  assert.deepEqual(days['2027-01-07'].map((x) => x.id), ['b', 'c', 'a', 'd']);
  assert.deepEqual(days['2027-01-08'], []);
  const c = clashes(list);
  assert.deepEqual(c.a, [{ with: 'Piano', who: ['K'] }]);
  assert.deepEqual(c.b, [{ with: 'Dentist', who: ['K'] }]);
  assert.equal(c.c, undefined, 'different people at the same time is not a clash');
  assert.equal(c.d, undefined, 'one ends as the next begins: no clash');
  const now = Date.parse(toInstant('2027-01-07', '16:45'));
  assert.deepEqual(nextFor(list, 'K', now).map((x) => x.id), ['b', 'a', 'd'], 'what is under way still counts');
  assert.deepEqual(nextFor(list, 'A2', Date.parse(toInstant('2027-01-07', '18:00'))), []);
});

// Planning inside a trip.
import { timeKey, fmtWhen, planOn, ideasOf, dayOf as tripDayOf } from '../app/js/engine/trips.js';

test('a trip\'s plan: each day in order, journeys and plans together, ideas apart', () => {
  const t = trip();
  t.plan = [
    { id: 'p1', date: '2027-03-12', time: 'Dinner', text: 'Dinner by the lake' },
    { id: 'p2', date: '2027-03-12', time: '08:00', text: 'Check out', kind: 'fixed' },
    { id: 'p3', date: '2027-03-12', time: '', text: 'The old church' },
    { id: 'p4', date: '', time: '', text: 'A boat trip, if the weather holds' },
    { id: 'p5', date: '2027-03-12', time: 'Morning', text: 'Market' },
  ];
  assert.deepEqual(validateTrip(t), []);
  assert.deepEqual(planOn(t, '2027-03-12').map((p) => p.id), ['p2', 'p5', 'p1', 'p3'], 'clock times and parts of the day sort together; no time comes last');
  assert.deepEqual(ideasOf(t).map((p) => p.id), ['p4']);
  const day = tripDayOf(t, '2027-03-12').map((r) => (r.leg ? r.leg.what : r.item.text));
  assert.deepEqual(day, ['Check out', 'Train between towns', 'Market', 'Dinner by the lake', 'The old church']);
  assert.equal(timeKey('9:05'), 545);
  assert.equal(fmtWhen('15:00'), '3pm');
  assert.equal(fmtWhen('9:30'), '9:30am');
  assert.equal(fmtWhen('Morning'), 'Morning');
  assert.equal(fmtWhen(''), '');
});

test('a plan that is not well formed is refused', () => {
  const bad = (plan) => validateTrip({ ...trip(), plan }).length > 0;
  assert.equal(bad('not a list'), true);
  assert.equal(bad([{ id: 'p', date: '2027-03-12', text: '' }]), true);
  assert.equal(bad([{ id: 'p', date: 'tomorrow', text: 'x' }]), true);
  assert.equal(bad([{ id: 'p', date: '', text: 'x'.repeat(201) }]), true);
  assert.equal(bad([{ id: 'p', date: '', text: 'x', kind: 'secret' }]), true);
  assert.equal(bad([{ id: 'p', date: '', text: 'Fine', note: 'Booking ref withheld', ref: 'ABC' }]), true, 'a reference field is refused in the plan too');
  assert.equal(bad([{ id: 'p', date: '', text: 'Fine' }]), false);
});
