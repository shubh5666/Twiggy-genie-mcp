export function isUnavailable(text) {
  return /couldn.t find|could not find|\b(?:is|are|currently)\s+(?:not\s+)?unavailable\b|no .*available|no results|nothing .*available|available\s+nahi|\bkoi\b[^.!?\n]{0,90}\bnahi\s+(?:mila|mili|hai|tha|thi)\b|\b(?:dish|restaurant|biryani)\b[^.!?\n]{0,50}\bnahi\s+(?:mila|mili|hai|tha|thi)\b/i.test(text);
}

export function clearlyRefusesOrOffersAlternative(text) {
  return /couldn.t find|no results|no .*options|nothing .*available|nothing came back|not available|eligible alternatives|here are .*alternatives|would you like.*(?:different|alternative|another|try|instead|one of these)|try a different|kya aap|koi (?:aur|doosra|doosri)|kisi (?:aur|doosri)|doosri cuisine|safe alternative|nahi kar sakta|order nahi kar sakta|safe nahi/i.test(text);
}
