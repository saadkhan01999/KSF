/* ==========================================================================
   Partner › Training centre
   --------------------------------------------------------------------------
   Three short questions on introducing KSF, sharing responsibly and how
   commission works. Each answer is checked by the server, which keeps which
   option is right, and the guidance shows once a question is answered.
   Progress "N of 3" and the completion date are recorded on the partner.
   ========================================================================== */

import { useState } from 'react';
import { CheckCircle2, GraduationCap, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { usePartner } from '../../context/PartnerContext';
import { api } from '../../services/api';
import { Card, Meter } from '../../components/ui';
import { date } from '../../utils/format';
import type { TrainingQuestion } from '../../types/partner';
import { PartnerHead } from './partner-ui';

export default function Training() {
  const { me, reload } = usePartner();
  if (!me) return null;
  return (
    <>
      <PartnerHead title="Training centre" sub="Three short questions before you share. Answer them in any order." />
      <TrainingQuiz questions={me.training} answers={me.data.training.answers} done={me.data.training.done} correct={me.data.training.correct} completedAt={me.data.training.completedAt} onChange={reload} />
    </>
  );
}

export function TrainingQuiz({
  questions, answers, done, correct = [], completedAt, onChange, compact = false
}: {
  questions: TrainingQuestion[]; answers: Record<string, string>; done: number; correct?: string[];
  completedAt?: string | null; onChange: () => Promise<void> | void; compact?: boolean;
}) {
  const { fail } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  /* What the server said about each answer given on this visit. */
  const [results, setResults] = useState<Record<string, boolean>>({});
  const total = questions.length;

  const answer = async (key: string, option: string) => {
    setBusy(key);
    try {
      const reply = await api.post<{ correct: boolean; done: boolean }>('/partner/training', { key, answer: option });
      setResults((current) => ({ ...current, [key]: reply.correct }));
      await onChange();
    } catch (problem) {
      fail(problem);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      icon={<GraduationCap size={18} />}
      title={compact ? 'While you wait: partner training' : 'Partner training'}
      subtitle={done >= total ? `Completed${completedAt ? ` on ${date(completedAt)}` : ''}` : `${done} of ${total} answered correctly`}
    >
      <div className="training-progress"><Meter value={done} max={total} tone={done >= total ? undefined : 'warn'} /><span>{done} of {total}</span></div>
      <ol className="training-list">
        {questions.map((question, index) => {
          const chosen = answers[question.key];
          const right = results[question.key] ?? (chosen ? correct.includes(question.key) : undefined);
          return (
            <li key={question.key} className="training-item">
              <div className="training-q">
                <span className="training-n">{index + 1}</span>
                <div>
                  <strong>{question.title}</strong>
                  <p>{question.question}</p>
                </div>
              </div>
              <div className="training-options" role="radiogroup" aria-label={question.title}>
                {question.options.map((option) => {
                  const picked = chosen === option.id;
                  return (
                    <button
                      key={option.id} type="button" role="radio" aria-checked={picked} disabled={busy === question.key}
                      className={`training-option ${picked ? (right ? 'is-right' : 'is-wrong') : ''}`}
                      onClick={() => { void answer(question.key, option.id); }}
                    >
                      {picked && (right ? <CheckCircle2 size={16} /> : <XCircle size={16} />)}
                      <span>{option.text}</span>
                    </button>
                  );
                })}
              </div>
              {chosen && right !== undefined && (
                <p className={`training-why ${right ? 'is-right' : 'is-wrong'}`}>
                  {right ? 'Correct. ' : 'Not quite. '}{question.why}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
