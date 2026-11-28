// Hash routes for the policy pages and privacy tools. Kept separate from the
// policy texts so the main bundle does not include them (pages are lazy-loaded).
export type LegalView = 'terms' | 'privacy' | 'community_guidelines' | 'cookies' | 'grievance' | 'privacy_rights' | 'children' | 'privacy_center' | 'grievance_desk';

export const LEGAL_HASHES: Record<string, LegalView> = {
  '#terms': 'terms',
  '#privacy': 'privacy',
  '#community-guidelines': 'community_guidelines',
  '#cookies': 'cookies',
  '#grievance': 'grievance',
  '#privacy-rights': 'privacy_rights',
  '#children': 'children',
  '#privacy-center': 'privacy_center',
  '#grievance-desk': 'grievance_desk',
};

export const legalViewFromHash = (hash: string): LegalView | null => LEGAL_HASHES[hash.split('?')[0]] ?? null;

export const FOOTER_LEGAL_LINKS: Array<{ href: string; label: string }> = [
  { href: '#terms', label: 'Terms' },
  { href: '#privacy', label: 'Privacy' },
  { href: '#community-guidelines', label: 'Community Guidelines' },
  { href: '#cookies', label: 'Cookies & storage' },
  { href: '#grievance', label: 'Grievances & reporting' },
  { href: '#privacy-center', label: 'Privacy Center' },
];
