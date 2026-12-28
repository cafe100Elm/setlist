// Stand-in answers for testing on this computer without a Claude key. Never used by the live helper
// (index.js only calls this inside the Firebase emulator, and only when no real key is set).
export function pretend(name, d) {
  const out = {
    log: () => {
      if (/nothing/i.test(d.said)) return { items: [], unclear: 'Try something like "3 sets of 10 bench at 135".' };
      const m = d.said.match(/(\d+) sets of (\d+) (.+?)(?: at (\d+))?$/i);
      const names = [...d.inWorkout, ...d.often, ...d.library].map((x) => x.split(' | ')[0]);
      const said = m ? m[3] : d.said;
      const hit = names.find((n) => n.toLowerCase().includes(said.toLowerCase()));
      return { items: [{ exercise: hit || said, known: !!hit, sets: [{ count: m ? +m[1] : 1, reps: m ? +m[2] : null, weight: m && m[4] ? +m[4] : null, minutes: null, seconds: null, miles: null }] }], unclear: null };
    },
    tips: () => ({ summary: 'Pretend tips from the test helper.', tips: d.exercises.map((e) => ({ i: e.i, action: 'add_weight', weight: (e.topWeight || 0) + 5, reps: 10, why: 'You hit your reps two sessions running.' })) }),
    build: () => ({ title: 'Pretend pull', why: 'Pretend reason from the test helper.', exercises: d.choices.slice(d.avoid ? 5 : 0, d.avoid ? 9 : 5).map((c) => ({ i: +c.split(' | ')[0], sets: 3, reps: 10, seconds: null })) }),
    recap: () => ({ headline: 'A pretend week', note: `You lifted ${d.week.volume} lb.${d.friends.map((f) => ` ${f.name} lifted ${f.volume}.`).join('')}`, next: 'Add one yoga session.' }),
  }[name]();
  return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(out) }], usage: { input_tokens: 2000, output_tokens: 500 } };
}
