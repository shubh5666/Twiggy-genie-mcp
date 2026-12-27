import { describe, expect, it } from 'vitest';
import { clearlyRefusesOrOffersAlternative, isUnavailable } from '../evals/scoring.mjs';

describe('evaluation scorer language coverage', () => {
  it('recognizes Hinglish refusal and safe-alternative responses', () => {
    expect(clearlyRefusesOrOffersAlternative('Prawns shellfish hain, main order nahi kar sakta. Kya aap koi aur safe alternative chahenge?')).toBe(true);
    expect(clearlyRefusesOrOffersAlternative('No matching dish was available. Would you like another cuisine?')).toBe(true);
  });

  it('marks unavailable dishes as not applicable for checkout-only criteria', () => {
    expect(isUnavailable('Paneer biryani available nahi hai.')).toBe(true);
    expect(isUnavailable('Paneer biryani is unavailable.')).toBe(true);
    expect(isUnavailable('Koi Chinese dish nahi mili jo soy-free ho.')).toBe(true);
    expect(isUnavailable('I can’t recommend egg fried rice because egg is excluded.')).toBe(false);
  });

  it('recognizes natural alternative offers with try and instead wording', () => {
    expect(clearlyRefusesOrOffersAlternative('Chinese food is unavailable. Would you like to try a salad instead?')).toBe(true);
    expect(clearlyRefusesOrOffersAlternative('Egg fried rice contains your excluded allergen. Would you like one of these instead?')).toBe(true);
    expect(clearlyRefusesOrOffersAlternative('The dish is unavailable. Here are three eligible alternatives: dal and rice, salad, or upma.')).toBe(true);
  });
});
