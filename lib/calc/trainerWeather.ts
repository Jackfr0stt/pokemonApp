import type { Trainer } from '../data';
import type { CalcField } from './index';

const LOCATION_WEATHER: Record<string, Pick<CalcField, 'weather' | 'terrain'>> = {
  'route-12-snow': { weather: 'Snow' },
  'route-13-sun':  { weather: 'Sun'  },
  'route-16-sand': { weather: 'Sand' },
  'route-18-rain': { weather: 'Rain' },
};

const ABILITY_WEATHER: Record<string, NonNullable<CalcField['weather']>> = {
  'Drought':        'Sun',
  'Drizzle':        'Rain',
  'Sand Stream':    'Sand',
  'Snow Warning':   'Snow',
  'Primordial Sea': 'Heavy Rain',
  'Desolate Land':  'Harsh Sunshine',
  'Delta Stream':   'Strong Winds',
};

/** The weather or terrain a trainer's fight starts with, as far as the list tells. */
export function trainerWeather(trainer: Trainer, locationId: string): Pick<CalcField, 'weather' | 'terrain'> {
  const name  = (trainer.name ?? '').toLowerCase();

  // 1. Explicit name tags — "(Permanent X)" or "(Starting X)"
  if (/permanent snow|starting snow/.test(name))             return { weather: 'Snow' };
  if (/permanent rain|starting rain/.test(name))             return { weather: 'Rain' };
  if (/permanent sun|starting sun|starting sunlight/.test(name)) return { weather: 'Sun' };
  if (/permanent sand|starting sand/.test(name))             return { weather: 'Sand' };
  if (/permanent misty terrain/.test(name))                  return { terrain: 'Misty' };
  if (/permanent electric terrain/.test(name))               return { terrain: 'Electric' };
  if (/permanent grassy terrain/.test(name))                 return { terrain: 'Grassy' };
  if (/permanent psychic terrain/.test(name))                return { terrain: 'Psychic' };

  // 2. Location-wide weather (RR named routes)
  const fromLoc = LOCATION_WEATHER[locationId];
  if (fromLoc) return fromLoc;

  // 3. Ability inference — first Pokémon with a weather-setting ability
  for (const mon of trainer.team) {
    const w = mon.ability ? ABILITY_WEATHER[mon.ability] : undefined;
    if (w) return { weather: w };
  }

  return {};
}
