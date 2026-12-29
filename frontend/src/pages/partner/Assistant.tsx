/* ==========================================================================
   Partner › Assistant
   --------------------------------------------------------------------------
   Drafts a message from written templates: an introduction, a follow-up
   for a pharmacy on its trial, or a demo invitation, focused on stock and
   expiry, daily sales reports or the medicine inventory, in English or
   Roman Urdu, with the pharmacy's and owner's names filled in. It runs in
   the browser: nothing typed here is sent anywhere. Edit the draft, copy it
   or open it in WhatsApp.
   ========================================================================== */

import { useMemo, useState } from 'react';
import { Check, Copy, MessageCircle, Sparkles } from 'lucide-react';
import { usePartner } from '../../context/PartnerContext';
import { Button, Card, Segmented, SelectInput, TextArea, TextInput } from '../../components/ui';
import { PartnerHead, taggedLink, useCopy } from './partner-ui';

type Kind = 'intro' | 'trial' | 'demo';
type Focus = 'expiry' | 'sales' | 'inventory';
type Language = 'en' | 'ur';

const FOCUS: Record<Language, Record<Focus, string>> = {
  en: {
    expiry: 'KSF warns you before a batch expires and shows exactly which shelf it is on, so less stock is written off.',
    sales: 'Every evening KSF shows the day’s sales, cash in hand and the best-selling medicines, without a register.',
    inventory: 'KSF keeps every medicine, batch and supplier in one list, and tells you what to reorder before it runs out.'
  },
  ur: {
    expiry: 'KSF batch expire hone se pehle bata deta hai aur yeh bhi ke woh kis shelf par hai, taake stock zaya na ho.',
    sales: 'Har shaam KSF din ki sales, cash aur sab se ziada bikne wali dawaiyan dikhata hai, register ki zaroorat nahin.',
    inventory: 'KSF har dawai, batch aur supplier ek jagah rakhta hai, aur khatam hone se pehle reorder ka bata deta hai.'
  }
};

function draft(kind: Kind, focus: Focus, language: Language, pharmacy: string, owner: string, link: string, code: string, me: string): string {
  const name = owner.trim() || (language === 'en' ? 'Sir' : 'Janab');
  const shop = pharmacy.trim() || (language === 'en' ? 'your pharmacy' : 'aap ki pharmacy');
  const point = FOCUS[language][focus];
  if (language === 'ur') {
    if (kind === 'intro') return `Assalam-o-alaikum ${name},\n\nMain ${me}, KSF Pharmacy ki taraf se. ${point}\n\n${shop} 15 din tak poora system muft istemal kar sakti hai, card ki zaroorat nahin.\n\nRegister: ${link}\nReferral code: ${code}\n\nAgar aap chahein to main aa kar dikha sakta hoon.`;
    if (kind === 'trial') return `Assalam-o-alaikum ${name},\n\n${shop} ka KSF trial kaisa chal raha hai? ${point}\n\nKoi sawal ho ya stock upload karne mein madad chahiye to bataiye, main haazir hoon.\n\n${me}, KSF partner`;
    return `Assalam-o-alaikum ${name},\n\nKya main ${shop} mein 15 minute ka KSF demo dikha sakta hoon? ${point}\n\nAap ka jo waqt munasib ho, bata dein.\n\nPehle dekhna chahein to: ${link} (code ${code})\n\n${me}, KSF partner`;
  }
  if (kind === 'intro') return `Assalam-o-alaikum ${name},\n\nI’m ${me}, a partner of KSF Pharmacy. ${point}\n\n${shop.charAt(0).toUpperCase()}${shop.slice(1)} can use the complete system free for 15 days. No card is needed.\n\nRegister here: ${link}\nReferral code: ${code}\n\nI’m happy to show you in person.`;
  if (kind === 'trial') return `Assalam-o-alaikum ${name},\n\nHow is the KSF trial going at ${shop}? ${point}\n\nIf you have a question, or want help adding your stock, just reply and I’ll come by.\n\n${me}, KSF partner`;
  return `Assalam-o-alaikum ${name},\n\nMay I show you a 15-minute KSF demo at ${shop}? ${point}\n\nTell me a time that suits you.\n\nTo look first: ${link} (code ${code})\n\n${me}, KSF partner`;
}

export default function Assistant() {
  const { me } = usePartner();
  const [kind, setKind] = useState<Kind>('intro');
  const [focus, setFocus] = useState<Focus>('expiry');
  const [language, setLanguage] = useState<Language>('en');
  const [pharmacy, setPharmacy] = useState('');
  const [owner, setOwner] = useState('');
  const [text, setText] = useState('');
  const [copied, copy] = useCopy();
  const link = useMemo(() => (me?.data.link ? taggedLink(me.data.link, 'whatsapp') : ''), [me?.data.link]);

  const generate = () => setText(draft(kind, focus, language, pharmacy, owner, link, me?.data.code ?? '', me?.data.name ?? ''));

  return (
    <>
      <PartnerHead title="Assistant" sub="Ready-made messages you can adjust. Drafted on this device; nothing is sent until you send it." />
      <div className="grid grid-2 partner-pair">
        <Card icon={<Sparkles size={18} />} title="What to write">
          <div className="col" style={{ gap: 14 }}>
            <SelectInput label="Message" value={kind} onChange={(e) => setKind(e.target.value as Kind)}
              options={[{ value: 'intro', label: 'Introduction' }, { value: 'trial', label: 'Trial follow-up' }, { value: 'demo', label: 'Demo invitation' }]} />
            <SelectInput label="Focus" value={focus} onChange={(e) => setFocus(e.target.value as Focus)}
              options={[{ value: 'expiry', label: 'Stock and expiry tracking' }, { value: 'sales', label: 'Daily sales reports' }, { value: 'inventory', label: 'Medicine inventory' }]} />
            <div className="grid-2">
              <TextInput label="Pharmacy (optional)" value={pharmacy} onChange={(e) => setPharmacy(e.target.value.slice(0, 80))} />
              <TextInput label="Owner (optional)" value={owner} onChange={(e) => setOwner(e.target.value.slice(0, 60))} />
            </div>
            <Segmented<Language> label="Language" value={language} onChange={setLanguage} options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'Roman Urdu' }]} />
            <Button variant="primary" icon={<Sparkles size={16} />} onClick={generate}>Generate draft</Button>
          </div>
        </Card>
        <Card title="Draft" subtitle="Edit it as you like before sending.">
          <div className="col" style={{ gap: 12 }}>
            <TextArea label="Message" rows={12} value={text} placeholder="Choose the message and press Generate draft." onChange={(e) => setText(e.target.value)} />
            <div className="share-buttons">
              <Button variant="outline" disabled={!text} icon={copied === 'draft' ? <Check size={16} /> : <Copy size={16} />} onClick={() => copy(text, 'draft')}>Copy draft</Button>
              {text && <a className="btn btn-secondary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> WhatsApp</a>}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
