export const thesisSteps = {
  position: {
    title: 'Make a claim',
    guidance: 'Answer your research question with a judgment a reasonable reader could dispute.',
    placeholder: 'The judgment you want to defend',
  },
  reason: {
    title: 'Give your reason',
    guidance: 'Explain why the claim follows. Think about an observation, reading, or comparison that could support your reasoning.',
    placeholder: 'Why you hold that judgment',
  },
  scope: {
    title: 'Set the scope',
    guidance: 'Name the setting, people, or conditions you mean. Choose a scope you can investigate in this essay.',
    placeholder: 'The setting or conditions where your claim applies',
  },
  application: {
    title: 'Name the design implication',
    guidance: 'Identify one thing an architect would do differently if your claim were persuasive. Use the decision to give your argument a concrete test.',
    placeholder: 'The decision that would change',
  },
  draft: {
    title: 'Put your thesis together',
    guidance: 'Use the notes you wrote for each part to draft a thesis in your own words.',
    placeholder: 'Your thesis draft',
  },
  sources: {
    title: 'Bring in your sources',
    guidance: 'Record a page or section for each reading. Explain whether its argument supports, complicates, or challenges your claim.',
    placeholder: 'Your reading notes and citations',
  },
  criteria: {
    title: 'Decide how to judge the design',
    guidance: 'Translate what you value into things you can observe or compare between design options.',
    placeholder: 'What you would look for in each option',
  },
  reflection: {
    title: 'Test and qualify the claim',
    guidance: 'Consider a serious objection or a result that would make you reconsider your judgment.',
    placeholder: 'An objection or observation that could change your mind',
  },
};

const common = new Set('the and are for but how where who what when why they them their this that these those its our your would could should have has will can design architecture architects building buildings place thing things'.split(' '));
const terms = text => new Set((text.toLowerCase().match(/\p{L}{3,}/gu) || [])
  .filter(word => !common.has(word)).map(word => word.replace(/s$/, '')));
const broad = /\b(?:all|every|no)\s+(?:architects?|buildings?|projects?|designs?|places?|people|cases)|\b(?:always|never|everywhere|everyone)\b/i;
const vague = /\b(?:something|some things|better|good design|more useful|works? well)\b/i;
const judgment = /\b(?:should|must|ought|prioriti[sz]e|require\w*|depends? on|works? best|matter\w* more|is preferable)\b/i;
const reasonLink = /\b(?:because|since|therefore|reduces?|allows?|results? in|leads? to|so that|by making)\b/i;
const action = /\b(?:keep|retain\w*|preserv\w*|remov\w*|replac\w*|mov\w*|shift\w*|add|open\w*|clos\w*|align\w*|orient\w*|extend\w*|separat\w*|combin\w*|connect\w*|compare|select\w*|limit\w*|widen\w*|reuse|chang\w*|locat\w*|adapt\w*|set\s+back)\b/i;

function repeats(text, previous) {
  const keys = terms(text);
  const base = terms(previous);
  const shared = [...keys].filter(word => base.has(word)).length;
  return shared >= 3 && shared >= keys.size * .8 && shared >= base.size * .65;
}

function carries(text, note) {
  const keys = terms(note);
  const draft = terms(text);
  const shared = [...keys].filter(word => draft.has(word)).length;
  return keys.size > 0 && shared >= Math.min(2, keys.size);
}

function draftFeedback(text, { position = '', reason = '', scope = '', application = '' }, unclear) {
  const strength = carries(text, position) && carries(text, reason)
    ? 'Your draft draws on wording from both your claim and your reason.' : '';
  let next = 'Read the claim and reason together. Would your evidence persuade someone who accepts the reason but disagrees with the judgment?';
  if (text.endsWith('?')) next = 'Your draft ends with a question. State the answer you want to defend.';
  else if (text.split(/\s+/).length > 85) next = 'Find the main claim and its strongest reason. Move background or extra examples to the introduction.';
  else if (unclear) next = 'What do you mean by “' + unclear + '” here? Name the difference a reader could recognize in your design.';
  else if (position && !carries(text, position) && !judgment.test(text)) next = 'Check that a reader can find the judgment you wrote in the Claim step.';
  else if (reason && !carries(text, reason) && !reasonLink.test(text)) next = 'Check where your draft explains why the judgment follows. Bring in the reason you wrote if that connection is missing.';
  else if (!reason && !reasonLink.test(text)) next = 'Point to where you explain why a reader should agree. If you can only point to the claim, develop a reason to support it.';
  else if (broad.test(text)) next = 'Check whether your evidence supports this broad wording. Use the Scope step to see where the claim applies.';
  else if (scope && !carries(text, scope)) next = 'Check whether the draft tells the reader which setting, people, or conditions your claim applies to.';
  else if (application && !carries(text, application)) next = 'Check that the design consequence is visible. It can go in a second sentence if the first is already doing enough.';
  return { strength, next };
}

export function thesisFeedback(id, answers) {
  const text = answers[id]?.trim();
  if (!text) return {};
  const unclear = text.match(vague)?.[0];
  switch (id) {
    case 'position':
      if (text.endsWith('?')) return { next: 'You have a question to investigate. Try answering it with the judgment you would defend.' };
      if (broad.test(text)) return { next: 'Your wording makes a broad claim. What is one plausible exception? Use it to decide how far the claim can reach.' };
      if (unclear) return { next: 'What would “' + unclear + '” mean in the project you have in mind? Name what you want an architect to value or change.' };
      return judgment.test(text)
        ? { strength: 'Your wording signals a judgment a reader can respond to.', next: 'Imagine a thoughtful objection. What would someone have to disagree with?' }
        : { next: 'Check that this states a judgment someone could dispute. What do you want an architect to value or do differently?' };
    case 'reason':
      if (repeats(text, answers.position || '')) return { next: 'The claim and reason use much of the same wording. What explains why the claim holds?' };
      if (!answers.position?.trim()) return { next: 'What judgment does this reason support? Return to the Claim step to make that connection clear.' };
      if (unclear) return { next: 'Go one step past “' + unclear + '”. Who would experience a change, and what evidence could show it?' };
      return {
        strength: reasonLink.test(text) ? 'Your wording starts to explain how one idea leads to another.' : '',
        next: answers.sources?.trim()
          ? 'Which passage from your notes supports this reason? Explain the connection in your own words.'
          : 'What passage, observation, or comparison could show that this reason holds? Add it to your reading notes.',
      };
    case 'scope':
      return broad.test(text)
        ? { next: 'Which project type, group of people, or conditions can your evidence actually speak to?' }
        : { next: 'Name a case just outside this scope. Would your argument still apply there? Use the answer to sharpen the boundary.' };
    case 'application':
      if (repeats(text, answers.position || '')) return { next: 'This echoes your claim. Name the decision someone could point to in a drawing, specification, or plan for how the place is used.' };
      return action.test(text)
        ? { strength: 'You’ve started naming a design action.', next: 'What would you compare it with to see whether it follows from your claim?' }
        : { next: 'What choice would the architect make differently? Name what would change in the building or in how people use it.' };
    case 'sources':
      return /\b(?:pp?\.?|pages?|sec\.?|section|ch\.?|chapter)\s*[\dIVX]+\b/i.test(text)
        ? { strength: 'You’ve included a page, chapter, or section to check.', next: 'State what the source argues and where it supports or challenges your reasoning.' }
        : { next: 'Add a page or section you can find again. Then explain how the reading bears on your claim.' };
    case 'criteria':
      if (/\b(?:better|good|successful|effective|appropriate)\b/i.test(text)) {
        return { next: 'Define what success would look like in this project. What could you see, measure, or ask users about?' };
      }
      return { next: 'Try applying each criterion to both design options. What observation would let you tell which option meets it?' };
    case 'reflection':
      return {
        strength: /\b(?:if|unless)\b/i.test(text) ? 'You’ve started naming a condition that could change your judgment.' : '',
        next: 'Say what would change if you saw this result. Would you revise the claim, narrow the scope, or choose a different design?',
      };
    case 'draft':
      return draftFeedback(text, answers, unclear);
    default:
      return {};
  }
}
