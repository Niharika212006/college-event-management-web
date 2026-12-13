export type UserRole = 'student' | 'organizer' | 'admin'
export type EventStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type RegistrationStatus = 'confirmed' | 'waitlisted' | 'cancelled'

export interface User {
  id: number
  name: string
  email: string
  role: UserRole
  department: string
  yearOfStudy: string
  rollNumber: string
  phone: string
  bio: string
  createdAt?: string
}

export interface UserStats {
  confirmedCount: number
  waitlistedCount: number
  bookmarkCount: number
  unreadNotifications: number
}

export interface AgendaItem {
  time: string
  title: string
}

export interface SpeakerItem {
  name: string
  role: string
}

export interface CampusEvent {
  id: number
  title: string
  slug: string
  summary: string
  description: string
  category: string
  clubId: number | null
  clubName: string
  clubAccent: string
  venueId: number | null
  venueName: string
  venueBuilding: string
  venueCapacity: number | null
  venueAmenities?: string
  venueAccessibility?: string
  organizerId: number
  organizerName: string
  startAt: string
  endAt: string
  registrationDeadline: string
  capacity: number
  confirmedCount: number
  waitlistedCount: number
  checkedInCount: number
  isTeamEvent: boolean
  minTeamSize: number
  maxTeamSize: number
  feeCents: number
  status: EventStatus
  featured: boolean
  bannerTheme: string
  tags: string[]
  agenda: AgendaItem[]
  speakers: SpeakerItem[]
  certificateEnabled: boolean
  avgRating: number | null
  reviewCount: number
  isBookmarked: boolean
  userRegistration: {
    id: number
    status: RegistrationStatus
    ticketCode: string
    checkedInAt: string | null
  } | null
  createdAt: string
}

export interface EventReview {
  id: number
  rating: number
  comment: string
  created_at: string
  author_name: string
  department: string
}

export interface EventAnnouncement {
  id: number
  title: string
  message: string
  priority: 'info' | 'important' | 'urgent'
  created_at: string
  author_name: string
}

export interface MyRegistration {
  id: number
  eventId: number
  ticketCode: string
  status: RegistrationStatus
  teamName: string
  teamMembersJson: string
  notes: string
  checkedInAt: string | null
  createdAt: string
  eventTitle: string
  category: string
  startAt: string
  endAt: string
  bannerTheme: string
  certificateEnabled: number | boolean
  isTeamEvent: number | boolean
  venueName: string
  venueBuilding: string
  clubName: string
}

export interface TicketPass {
  id: number
  ticketCode: string
  status: RegistrationStatus
  attendeeName: string
  attendeeEmail: string
  department: string
  rollNumber: string
  teamName: string
  teamMembers: string[]
  checkedInAt: string | null
  eventId: number
  eventTitle: string
  category: string
  startAt: string
  endAt: string
  venueName: string
  venueBuilding: string
  clubName: string
  bannerTheme: string
  certificateEnabled: boolean
  qrPayload: string
  qrSvg: string
}

export interface CertificateData {
  certificateId: string
  attendeeName: string
  department: string
  rollNumber: string
  teamName: string
  eventTitle: string
  category: string
  clubName: string
  organizerName: string
  eventDate: string
  issuedAt: string
}

export interface Club {
  id: number
  name: string
  slug: string
  category: string
  description: string
  email: string
  accentColor: string
  leadName: string
  followerCount: number
  eventCount: number
  isFollowing: number | boolean
}

export interface Venue {
  id: number
  name: string
  building: string
  capacity: number
  amenities: string
  accessibilityNotes: string
  upcomingBookings?: number
}

export interface PaymentRecord {
  id: number
  registrationId: number | null
  eventId: number
  provider: 'campuspay' | 'stripe'
  transactionRef: string
  paymentMethod: string
  subtotalCents: number
  discountCents: number
  amountCents: number
  promoCode: string
  currency: string
  status: 'pending' | 'paid' | 'refunded' | 'failed'
  cardLast4: string
  paidAt: string | null
  refundedAt: string | null
  createdAt: string
  eventTitle: string
  startAt: string
  ticketCode: string | null
}

export interface PaymentLedgerItem {
  id: number
  transactionRef: string
  paymentMethod: string
  amountCents: number
  discountCents: number
  promoCode: string
  status: 'pending' | 'paid' | 'refunded' | 'failed'
  paidAt: string | null
  refundedAt: string | null
  eventTitle: string
  attendeeName: string
  attendeeEmail: string
}

export interface EventQuestion {
  id: number
  eventId: number
  question: string
  answer: string
  answeredAt: string | null
  upvotes: number
  createdAt: string
  authorName: string
  authorDepartment: string
  answeredByName: string | null
  hasUpvoted: number | boolean
}

export interface AnnouncementItem {
  id: number
  eventId: number | null
  eventTitle: string | null
  title: string
  message: string
  priority: 'info' | 'important' | 'urgent'
  createdAt: string
  authorName: string
  authorRole: string
}

export interface NotificationItem {
  id: number
  title: string
  message: string
  type: string
  linkEventId: number | null
  isRead: number | boolean
  createdAt: string
}

export interface AttendeeRow {
  id: number
  ticketCode: string
  status: RegistrationStatus
  teamName: string
  teamMembersJson: string
  notes: string
  checkedInAt: string | null
  createdAt: string
  userName: string
  userEmail: string
  department: string
  rollNumber: string
}

export interface AnalyticsOverview {
  kpis: {
    totalEvents: number
    approvedEvents: number
    pendingEvents: number
    totalRegistrations: number
    totalWaitlisted: number
    totalCheckIns: number
    totalRevenueCents: number
  }
  byCategory: Array<{
    category: string
    eventCount: number
    registrations: number
    checkIns: number
  }>
  topEvents: Array<{
    id: number
    title: string
    category: string
    startAt: string
    capacity: number
    status: EventStatus
    venueName: string | null
    confirmedCount: number
    waitlistedCount: number
    checkedInCount: number
    revenueCents: number
  }>
  pendingApprovals: Array<{
    id: number
    title: string
    category: string
    startAt: string
    capacity: number
    organizerName: string
    venueName: string | null
    clubName: string | null
  }>
}
