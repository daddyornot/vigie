import type { Advice, Node, Step } from './playbooks';

export interface Passed {
  step: Step;
  answer: boolean;
  /** Vigie a répondu seule, ou c'est toi. */
  because?: string;
}
export interface Walk {
  passed: Passed[];
  /** La question en cours, ou `null` quand le conseil est trouvé. */
  step: Step | null;
  advice: Advice | null;
}

/** Suit le guide avec les réponses déjà données. Vigie répond elle-même à tout ce qu'elle sait. */
export function walk(root: Node, answers: ReadonlyMap<string, boolean>): Walk {
  const passed: Passed[] = [];
  let node = root;
  while ('question' in node) {
    const step: Step = node;
    const given = answers.get(step.question);
    // Ta réponse l'emporte : tu peux corriger Vigie.
    const answer = given ?? step.known?.answer;
    if (answer === undefined) return { passed, step, advice: null };
    passed.push({ step, answer, ...(given === undefined && step.known ? { because: step.known.because } : {}) });
    node = answer ? step.yes : step.no;
  }
  return { passed, step: null, advice: node };
}
