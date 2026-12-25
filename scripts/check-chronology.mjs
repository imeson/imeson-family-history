#!/usr/bin/env node
// Chronology + 110-year living-person audit over data/people/.
// Hard errors only when every reading of fuzzy dates contradicts.
// Approximate / ambiguous dates produce warnings, not failures.
//
// Usage: node scripts/check-chronology.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFamily } from './load.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN_PARENT_AGE = 12;
const MAX_LIVING_AGE = 110;
const CURRENT_YEAR = new Date().getFullYear();

const AMBIGUOUS = /\b(?:about|abt\.?|circa|ca\.?|c\.|before|bef\.?|after|aft\.?|between|bet\.?|or|by|estimated|est\.?|say|possibly|probably|perhaps)\b|\?|\/|–|—/i;
const YEAR_RE = /\b(1[0-9]{3}|20[0-9]{2})\b/g;

/**
 * Parse a genealogy date into inclusive year bounds.
 * Returns { earliest, latest, ambiguous, raw } or null when no year is present.
 * "about Y" / ranges widen the window so hard errors only fire when unambiguous.
 */
export function parseYearBounds(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const years = [...s.matchAll(YEAR_RE)].map(m => +m[1]);
  if (!years.length) return null;
  const ambiguous = AMBIGUOUS.test(s) || years.length > 1;
  let earliest = Math.min(...years);
  let latest = Math.max(...years);
  if (/\b(?:about|abt\.?|circa|ca\.?|c\.|estimated|est\.?|say|possibly|probably|perhaps)\b/i.test(s)) {
    earliest -= 2;
    latest += 2;
    return { earliest, latest, ambiguous: true, raw: s };
  }
  if (/\b(?:before|bef\.?)\b/i.test(s)) {
    // Upper bound only: year may be earlier.
    return { earliest: null, latest, ambiguous: true, raw: s };
  }
  if (/\b(?:after|aft\.?)\b/i.test(s)) {
    return { earliest, latest: null, ambiguous: true, raw: s };
  }
  if (years.length > 1 || /[–—\/-]/.test(s.replace(/\b\d{1,2}[\/.]\d{1,2}[\/.]\d{4}\b/g, ''))) {
    return { earliest, latest, ambiguous: true, raw: s };
  }
  return { earliest, latest, ambiguous, raw: s };
}

function yearsBetween(earlier, later) {
  if (earlier == null || later == null) return null;
  return later - earlier;
}

function posthumousAllowance(sex) {
  return sex === 'F' ? 0 : 1; // fathers / unknown: pregnancy allowance
}

export function auditChronology(people, { currentYear = CURRENT_YEAR, maxAge = MAX_LIVING_AGE } = {}) {
  const errors = [];
  const warnings = [];
  const bounds = new Map();

  for (const p of people.values()) {
    const birth = parseYearBounds(p.birth?.date);
    const death = parseYearBounds(p.death?.date);
    bounds.set(p.id, { birth, death });

    // Birth strictly after death in every reading: birth_earliest > death_latest.
    const gap = yearsBetween(death?.latest, birth?.earliest);
    if (gap != null && gap > 0) {
      errors.push(p.id + ': birth year (' + birth.raw + ') is after death year (' + death.raw + ')');
    } else if (birth && death && (birth.ambiguous || death.ambiguous)) {
      // Near-miss: a single-year reading would contradict, but the widened window does not.
      const tightBirth = birth.ambiguous ? null : birth.earliest;
      const tightDeath = death.ambiguous ? null : death.latest;
      const years = [...String(p.birth?.date ?? '').matchAll(YEAR_RE)].map(m => +m[1]);
      const dYears = [...String(p.death?.date ?? '').matchAll(YEAR_RE)].map(m => +m[1]);
      if (years.length && dYears.length && Math.min(...years) > Math.max(...dYears)) {
        warnings.push(
          p.id + ': birth "' + birth.raw + '" looks later than death "' + death.raw
          + '" on face value, but ambiguous wording prevented a hard error'
        );
      } else if (tightBirth != null && tightDeath != null && tightBirth > tightDeath) {
        warnings.push(
          p.id + ': birth "' + birth.raw + '" vs death "' + death.raw
          + '" needs a closer look (ambiguous dates)'
        );
      }
    }

    // 110-year living-person rule — hard error only on a clear, unambiguous birth year.
    const hasDeath = !!(p.death && (p.death.date || p.death.place || p.death.sources?.length));
    if (!p.living && !hasDeath && birth && birth.earliest != null) {
      const ageFromLatest = birth.latest != null ? currentYear - birth.latest : null;
      if (!birth.ambiguous && birth.earliest === birth.latest && ageFromLatest != null && ageFromLatest <= maxAge) {
        errors.push(
          p.id + ': born ' + birth.raw + ' (within last ' + maxAge
          + ' years) has no death date and living is not true — set living: true or record a death'
        );
      } else if (ageFromLatest != null && ageFromLatest <= maxAge) {
        warnings.push(
          p.id + ': approximate birth "' + birth.raw + '" is within the last ' + maxAge
          + ' years with no death date; confirm living: true or find a death record'
        );
      }
    }
  }

  for (const p of people.values()) {
    const childBirth = bounds.get(p.id)?.birth;
    for (const role of ['father', 'mother']) {
      const pid = p.parents?.[role];
      if (!pid) continue;
      const parent = people.get(pid);
      if (!parent) continue;
      const pb = bounds.get(pid)?.birth;
      const pd = bounds.get(pid)?.death;

      // Parent younger than 12 in every reading: child_birth_latest - parent_birth_earliest < 12
      const ageGap = yearsBetween(pb?.earliest, childBirth?.latest);
      if (ageGap != null && ageGap < MIN_PARENT_AGE) {
        errors.push(
          p.id + ': ' + role + ' ' + pid + ' would be only ' + ageGap
          + ' at this birth (minimum ' + MIN_PARENT_AGE + ')'
        );
      } else if (pb && childBirth && (pb.ambiguous || childBirth.ambiguous)) {
        const faceParent = [...String(parent.birth?.date ?? '').matchAll(YEAR_RE)].map(m => +m[1]);
        const faceChild = [...String(p.birth?.date ?? '').matchAll(YEAR_RE)].map(m => +m[1]);
        if (faceParent.length && faceChild.length) {
          const faceAge = Math.min(...faceChild) - Math.max(...faceParent);
          if (faceAge < MIN_PARENT_AGE) {
            warnings.push(
              p.id + ': ' + role + ' ' + pid + ' looks younger than ' + MIN_PARENT_AGE
              + ' on face-value years (ambiguous dates prevented a hard error)'
            );
          }
        }
      }

      // Parent dead before birth (mother: same year ok; father: +1 year for pregnancy).
      const deadGap = yearsBetween(pd?.latest, childBirth?.earliest);
      const allow = posthumousAllowance(parent.sex);
      if (deadGap != null && deadGap > allow) {
        errors.push(
          p.id + ': born after ' + role + ' ' + pid + ' died'
          + ' (child ' + (childBirth?.raw || '?') + ', death ' + (pd?.raw || '?')
          + '; allowance ' + allow + ' year' + (allow === 1 ? '' : 's') + ')'
        );
      } else if (pd && childBirth && (pd.ambiguous || childBirth.ambiguous)) {
        const faceDeath = [...String(parent.death?.date ?? '').matchAll(YEAR_RE)].map(m => +m[1]);
        const faceChild = [...String(p.birth?.date ?? '').matchAll(YEAR_RE)].map(m => +m[1]);
        if (faceDeath.length && faceChild.length) {
          const faceGap = Math.min(...faceChild) - Math.max(...faceDeath);
          if (faceGap > allow) {
            warnings.push(
              p.id + ': may be born after ' + role + ' ' + pid
              + ' died on face-value years (ambiguous dates prevented a hard error)'
            );
          }
        }
      }
    }
  }

  return { errors, warnings };
}

function main() {
  const family = loadFamily(ROOT);
  const { errors, warnings } = auditChronology(family.people);

  for (const w of warnings) console.warn('chronology warning: ' + w);
  if (errors.length) {
    for (const e of errors) console.error('chronology: ' + e);
    console.error(errors.length + ' chronology error(s).');
    process.exit(1);
  }
  console.log(
    'Chronology OK: ' + family.people.size + ' people'
    + (warnings.length ? ' (' + warnings.length + ' warning' + (warnings.length === 1 ? '' : 's') + ')' : '')
    + '.'
  );
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) main();
