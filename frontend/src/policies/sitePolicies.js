export const customerService = {
  phone: "+20 2 0000 4826",
  email: "support@caironationalcinema.example",
  socialChannels: [
    { label: "Instagram", href: "https://www.instagram.com/" },
    { label: "Facebook", href: "https://www.facebook.com/" },
  ],
};

export const sitePolicies = {
  "/about-us": {
    title: "About Us",
    sections: [
      {
        heading: "Find your next film",
        text: "At Cairo National Cinema, you can explore what’s showing, compare screening times, and choose your seats before you arrive.",
        action: { to: "/movies", label: "See what’s showing" },
      },
      {
        heading: "Plan your visit",
        text: "Add popcorn, snacks, or drinks when you book. Once your reservation is confirmed, find your e-tickets and screening details in My Bookings.",
        action: { to: "/snacks", label: "View snacks and drinks" },
      },
    ],
  },
  "/faq": {
    title: "FAQ",
    sections: [
      {
        heading: "How do I book tickets?",
        text: "Choose a movie and a showtime, then select your seats. Sign in to reserve them and finish checkout while the hold is active.",
        action: { to: "/movies", label: "Find a showtime" },
      },
      {
        heading: "When can I add snacks?",
        text: "Reserve seats first, then add snacks at checkout. If you already have an active reservation, you can also add snacks from the Snacks & Drinks page.",
        action: { to: "/snacks", label: "Browse snacks and drinks" },
      },
      {
        heading: "Where are my e-tickets?",
        text: "Your e-tickets appear on the confirmation page. To find them again, open My Bookings and select Show e-tickets on the confirmed booking.",
        action: { to: "/account", label: "Go to My Account" },
      },
      {
        heading: "Can I cancel my booking?",
        text: "Yes, if your booking is pending or confirmed and the scheduled screening is at least 24 hours away. Open My Bookings to see whether you can cancel.",
        action: { to: "/returns-and-refunds", label: "Read the refund policy" },
      },
    ],
  },
  "/privacy-policy": {
    title: "Privacy Policy",
    sections: [
      {
        heading: "Information we collect",
        text: "When you create an account, we ask for your name, email address, and password. We store a hash of your password. When you make a reservation, we record your screening, seats, any snack orders, and your ticket codes.",
      },
      {
        heading: "How we use your information",
        text: "We use your information to sign you in, manage your reservations and waitlist requests, issue e-tickets, and show your booking history. Checkout records the amount, method, and outcome of simulated payments. It does not collect real card or wallet details.",
      },
      {
        heading: "Managing your account",
        text: "You can view and update your name and email in My Account. Signing out ends your current session. Your bookings remain available when you sign in again.",
        action: { to: "/account", label: "Go to My Account" },
      },
      {
        heading: "Privacy questions",
        text: "Keep your password, booking references, and ticket QR codes private. Our Contact Us page lists the customer service channels.",
        action: { to: "/contact", label: "Contact Us" },
      },
    ],
  },
  "/terms-and-conditions": {
    title: "Terms and Conditions",
    sections: [
      {
        heading: "Showtimes and prices",
        text: "Showtimes are displayed in Cairo local time. Check the film, date, hall, and seats before completing your reservation. Your booking summary shows the total for your selections, including any snacks you add.",
      },
      {
        heading: "Seat reservations",
        text: "A seat reservation is held for up to ten minutes or until the showtime begins, whichever comes first. Complete checkout while the hold is active to confirm your booking.",
      },
      {
        heading: "Snacks and checkout",
        text: "Snack pre-orders are optional and require an active seat reservation. Availability is checked at checkout. Card and wallet payments are simulated and no money is charged.",
      },
      {
        heading: "E-tickets",
        text: "When your booking is confirmed, My Bookings shows an e-ticket for each seat. Keep your booking reference and QR codes private.",
      },
      {
        heading: "Cancellations",
        text: "Eligible bookings can be cancelled from your booking history.",
        action: { to: "/returns-and-refunds", label: "Read the cancellation policy" },
      },
    ],
  },
  "/returns-and-refunds": {
    title: "Returns and Refunds",
    footerLabel: "Refunds",
    sections: [
      {
        heading: "When you can cancel",
        text: "You can cancel a pending or confirmed booking at least 24 hours before the scheduled showtime. A booking cannot be cancelled through the app once it is inside that window or the showtime is no longer scheduled.",
      },
      {
        heading: "How to cancel",
        text: "Sign in, go to My Account, and open My Bookings. Choose Cancel booking on the eligible booking and confirm. The seats are released when the cancellation succeeds.",
        action: { to: "/account", label: "Go to My Account" },
      },
      {
        heading: "Snack pre-orders",
        text: "Cancelling a booking also cancels any associated snack order that is still pending or confirmed. Orders that have already moved into preparation or service are handled separately by staff.",
      },
      {
        heading: "Refund status",
        text: "When an eligible booking is cancelled, any successful simulated payment is marked as refunded. No funds are collected or returned.",
      },
    ],
  },
  "/contact": {
    title: "Contact Us",
    sections: [
      {
        heading: "Customer service",
        text: "For questions about screenings, tickets, or snack orders, have your booking reference handy. The phone and email shown are sample contact details.",
        details: [
          { label: "Phone", value: customerService.phone },
          { label: "Email", value: customerService.email },
        ],
      },
      {
        heading: "Booking questions",
        text: "Check your booking status, open your e-tickets, or cancel an eligible reservation from My Bookings.",
        action: { to: "/account", label: "Go to My Account" },
      },
      {
        heading: "Follow us",
        socialLinks: customerService.socialChannels,
      },
    ],
  },
};
