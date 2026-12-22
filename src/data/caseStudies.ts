// Case studies for the "Recent work" section on the home page.
//
// The section is hidden while this list is empty. Add only real, approved
// client projects (up to three are shown). Do not add sample or placeholder work.

export interface CaseStudy {
  name: string;
  problem: string;
  whatWeBuilt: string;
  result: string;
  /** Imported image URL or a path under /public. */
  image: string;
  imageAlt: string;
}

export const CASE_STUDIES: CaseStudy[] = [];
