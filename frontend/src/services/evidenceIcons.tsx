import {
  AlertTriangle,
  BarChart3,
  Briefcase,
  CalendarClock,
  ClipboardList,
  FileText,
  FolderOpen,
  Mail,
  MessageSquare,
  PhoneCall,
  ShieldAlert,
  UserCheck,
} from 'lucide-react'

export const EVIDENCE_ICONS = [
  { key: 'file', label: 'Document / File', Icon: FileText },
  { key: 'complaint', label: 'Complaint / Alert', Icon: AlertTriangle },
  { key: 'resume', label: 'Resume / Profile', Icon: Briefcase },
  { key: 'attendance', label: 'Attendance / Log', Icon: CalendarClock },
  { key: 'email', label: 'Email / Chat', Icon: Mail },
  { key: 'performance', label: 'Performance / Chart', Icon: BarChart3 },
  { key: 'interview', label: 'Interview / Notes', Icon: ClipboardList },
  { key: 'reference', label: 'Reference / Call', Icon: PhoneCall },
  { key: 'policy', label: 'Policy / Audit', Icon: ShieldAlert },
  { key: 'hr', label: 'HR / Manager Note', Icon: UserCheck },
  { key: 'folder', label: 'CRM / Records', Icon: FolderOpen },
  { key: 'social', label: 'Review / Social', Icon: MessageSquare },
] as const

export type EvidenceIconKey = (typeof EVIDENCE_ICONS)[number]['key']

export function EvidenceIcon({ icon, size = 18 }: { icon?: string | null; size?: number }) {
  const entry = EVIDENCE_ICONS.find((item) => item.key === icon) ?? EVIDENCE_ICONS[0]
  const IconComponent = entry.Icon
  return <IconComponent size={size} />
}
