import React from 'react';
import {
  Activity, BarChart3, CalendarDays, ClipboardList, Cloud, Code2, Compass, Database, FileText, FlaskConical,
  GitBranch, Globe, GraduationCap, Hammer, Handshake, HeartHandshake, Infinity as InfinityIcon, LayoutTemplate,
  Map as MapIcon, MessageCircle, MessageSquareCode, Mic, Network, PenTool, Rocket, Server, ShieldCheck, Sparkles,
  Target, UserRound, Users,
} from 'lucide-react';

/** Icon keys the backend's level definitions use (levelOverview.schemas.ts ModuleIcon). */
const ICONS = {
  compass: Compass,
  user: UserRound,
  map: MapIcon,
  target: Target,
  layout: LayoutTemplate,
  code: Code2,
  server: Server,
  database: Database,
  cloud: Cloud,
  shield: ShieldCheck,
  pen: PenTool,
  git: GitBranch,
  hammer: Hammer,
  review: MessageSquareCode,
  users: Users,
  calendar: CalendarDays,
  mentor: GraduationCap,
  rocket: Rocket,
  flask: FlaskConical,
  activity: Activity,
  network: Network,
  message: MessageCircle,
  mic: Mic,
  file: FileText,
  list: ClipboardList,
  handshake: Handshake,
  chart: BarChart3,
  globe: Globe,
  heart: HeartHandshake,
  sparkles: Sparkles,
  infinity: InfinityIcon,
};

/**
 * A module's illustration: the icon on a glossy tile in the level's colour, so every card reads
 * as part of the same set as the reference's 3D icons.
 */
export function ModuleArt({ icon, size = 30 }) {
  const Icon = ICONS[icon] ?? Code2;
  return (
    <span className="lv-art" aria-hidden="true">
      <span className="lv-art__tile"><Icon size={size} strokeWidth={2.2} /></span>
    </span>
  );
}
