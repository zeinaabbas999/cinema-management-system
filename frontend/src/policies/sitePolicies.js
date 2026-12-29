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
        text: "Explore films now showing and upcoming releases at Cairo National Cinema. Watch available trailers, compare screening times, and choose your seats before you arrive.",
        action: { to: "/movies", label: "See what’s showing" },
      },
      {
        heading: "Plan your visit",
        text: "Browse our snacks and drinks menu and pre-order your favourites during checkout. Once an online booking is confirmed, find your e-tickets and screening details in My Bookings.",
        action: { to: "/snacks", label: "View snacks and drinks" },
      },
      {
        heading: "Book at the cinema",
        text: "You can also book tickets at the cinema counter without creating an online account. Our staff can help you select a screening, choose seats, add snacks and receive printed tickets.",
      },
    ],
  },
  "/faq": {
    title: "FAQ",
    sections: [
      {
        heading: "How do I book tickets?",
        text: "Choose a movie from Now Showing, select a showtime and sign in to reserve your seats. Complete checkout before the reservation expires. For bookings at the cinema counter, staff can assist you without an online account.",
        action: { to: "/movies", label: "Find a showtime" },
      },
      {
        heading: "Can I book an upcoming movie?",
        text: "Upcoming movies are available to browse before bookings open. Once a film moves to Now Showing, you can select its available screenings. Watch Trailer appears on movie pages with a supported video link.",
        action: { to: "/movies/upcoming", label: "Browse upcoming movies" },
      },
      {
        heading: "How do I change my seats or screening?",
        text: "Use Edit seats during checkout to adjust an active unpaid reservation. Changing to another screening or releasing the reservation frees your previously reserved seats and removes saved snacks. You will be asked to confirm the change.",
      },
      {
        heading: "When can I add snacks?",
        text: "The Snacks & Drinks page displays our menu, prices and available sizes. Reserve seats first, then add optional snacks at checkout before paying. Additional snacks may be purchased at the cinema counter.",
        action: { to: "/snacks", label: "Browse snacks and drinks" },
      },
      {
        heading: "Where are my e-tickets?",
        text: "Online e-tickets appear on your booking confirmation page. To find them again, open My Bookings and select Show e-tickets on a confirmed booking. Counter bookings have printable tickets and a booking reference.",
        action: { to: "/account", label: "Go to My Account" },
      },
      {
        heading: "Can I cancel my booking?",
        text: "Confirmed bookings can be cancelled at least 24 hours before a scheduled screening, subject to payment status. An active unpaid reservation can also be released from checkout or My Bookings. If you bought tickets at the counter, ask staff for assistance.",
        action: { to: "/returns-and-refunds", label: "Read the refund policy" },
      },
      {
        heading: "What if a screening is sold out?",
        text: "Sign in and join the waitlist for the number of seats you need. Offers are for adjacent seats in the same row and depend on availability. If seats become available, you will receive a notification with an expiry deadline and an option to accept the offer.",
      },
      {
        heading: "What if my online payment is declined?",
        text: "Return to checkout and try again while your reservation is active and enough time remains. If your reservation expires, choose seats again. A successful payment that arrives too late to confirm your booking requires review by customer service.",
      },
    ],
  },
  "/privacy-policy": {
    title: "Privacy Policy",
    sections: [
      {
        heading: "Information we collect",
        text: "When you create an online account, we ask for your name, email address and password. We store a hash of your password. Reservations include screening information, seats, snack orders and ticket codes. Walk-in bookings are recorded under the assisting staff account and do not require the customer's name or personal details.",
      },
      {
        heading: "How we use your information",
        text: "We use account and booking information to manage reservations, waitlist offers, notifications, tickets and booking history. Online checkout uses Paymob Test. Counter transactions record the amount, payment method, result and assisting staff member. Card details are not entered or stored in our website, and no real payment is collected in Test mode.",
      },
      {
        heading: "External video players",
        text: "Movie trailers open in an embedded YouTube player when you choose Watch trailer. YouTube is an external service and may process connection and device information according to its own privacy practices. The trailer popup also offers an external YouTube link.",
      },
      {
        heading: "Managing your account",
        text: "You can view and update your name and email in My Account. Signing out ends your current browser session. Confirmed and cancelled online bookings remain available when you sign in again. Expired unpaid reservations are removed from the customer booking history.",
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
        text: "Showtimes are displayed in Cairo local time and prices are in Egyptian pounds. Check the film, date, hall and seats before paying. Your booking summary includes each selected ticket and snack. Upcoming movies can be viewed before their tickets become available.",
      },
      {
        heading: "Seat reservations",
        text: "Seats are reserved for up to ten minutes or until the showtime begins, whichever comes first. You can edit an unpaid reservation without restarting its timer. Releasing a reservation or confirming a change of screening frees the previously held seats. Expired holds are released automatically.",
      },
      {
        heading: "Snacks and checkout",
        text: "Snack pre-orders are optional and must be saved before payment. Prices and stock are checked at checkout. Online card payments take place through Paymob Test. At the counter, staff can record cash or simulated card-terminal results. No real money is charged.",
      },
      {
        heading: "Payment verification",
        text: "Start online payment with at least one minute remaining on your reservation. Seats may remain protected for up to two additional minutes during payment verification, ending no later than showtime. If payment is declined, you may retry while the original hold remains active. If seats are no longer available when a payment succeeds, the booking requires administrative review.",
      },
      {
        heading: "E-tickets",
        text: "Each confirmed seat has a unique e-ticket. Online tickets are available on the confirmation page and in My Bookings. Staff can print tickets for walk-in customers. Keep booking references and QR codes private and bring your ticket to the screening.",
      },
      {
        heading: "Cancellations and waitlists",
        text: "Eligible bookings may be cancelled according to the refund policy. Waitlist offers are subject to available adjacent seats and must be accepted before their deadline. If the cinema cancels a screening, affected online bookings and waitlist requests will receive a notification. Counter booking holders can contact the cinema with their reference.",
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
        text: "Confirmed bookings can be cancelled at least 24 hours before a scheduled showtime, subject to payment status. An active unpaid reservation may be released before payment. Once payment verification is in progress, wait for the outcome before releasing or changing your reservation.",
      },
      {
        heading: "How to cancel",
        text: "Sign in, open My Bookings and choose Cancel booking on an eligible confirmed booking, then confirm the action. To abandon an unpaid reservation, select Release reservation. For a counter booking, contact staff with your booking reference.",
        action: { to: "/account", label: "Go to My Account" },
      },
      {
        heading: "Snack pre-orders",
        text: "Cancelling a booking also cancels any associated snack order that is still pending or confirmed. Orders that have already moved into preparation or service are handled separately by staff.",
      },
      {
        heading: "Refund status",
        text: "For eligible cancellations, the system records a refund status for successful Test or counter payments. No real funds are collected or returned. Exceptional payments, including a late successful Paymob Test callback, may require administrative review before their refund status is recorded.",
      },
      {
        heading: "Cinema-initiated cancellations",
        text: "If the cinema cancels a screening, affected bookings and waitlist requests are closed and reserved seats are released. Online customers receive a notification explaining the reason and refund arrangements. Successful Paymob Test payments are flagged for full refund review. Counter booking holders should contact staff with their booking reference.",
      },
    ],
  },
  "/contact": {
    title: "Contact Us",
    sections: [
      {
        heading: "Customer service",
        text: "For questions about screenings, tickets, snack orders or payment reviews, have your booking reference ready. For walk-in bookings, use the reference printed on your ticket. The phone and email shown are sample contact details.",
        details: [
          { label: "Phone", value: customerService.phone },
          { label: "Email", value: customerService.email },
        ],
      },
      {
        heading: "Booking questions",
        text: "Online customers can check their booking status, e-tickets, notifications and eligible cancellation options in My Account. Staff can assist with counter booking and ticket enquiries.",
        action: { to: "/account", label: "Go to My Account" },
      },
      {
        heading: "Follow us",
        socialLinks: customerService.socialChannels,
      },
    ],
  },
};
