# Cairo National Cinema

## Software Requirements Specification

### 1. Preface

This specification is intended for the project team, system users, testers and assessors. It describes the services, constraints and acceptance criteria for the single-cinema system.

| Version | Changes |
| --- | --- |
| Initial Phase 2 specification | Defined the original customer, staff and administrator requirements. |
| Final revision | Updated the requirements for booking recovery, Paymob Test, waitlists, notifications, walk-in bookings, receipt printing, administration, testing and deployment. |
| UGRF extension | Added an interactive 3D seat perspective, responsive controls, shared auditorium layout and performance verification. |


### 2. Introduction and scope

Cairo National Cinema (CNC) is a web application for managing the operations of a single cinema. It allows customers to discover films, choose screenings and seats, order refreshments, complete checkout and receive electronic tickets. Staff can serve walk-in customers at the cinema counter. Administrators manage the cinema's catalog, schedule, halls, inventory, accounts and operational reports.

The current release uses Paymob Test for online payments. Counter payments record cash received or a simulated card-terminal result. Real online payments and physical payment or ticket-scanning hardware are outside the current project scope.

#### Glossary

| Term | Meaning |
| --- | --- |
| Showtime | A scheduled screening of one movie in a hall, with a start time, end time and price. |
| Seat hold | A temporary allocation of seats under an unpaid pending booking. |
| Seat allocation | A record that prevents a seat from being assigned to another reservation or offer for the same showtime. |
| Walk-in booking | A reservation recorded under the assisting staff account for a visitor purchasing tickets at the cinema. |
| Waitlist offer | A temporary assignment of available seats to a waiting customer. |
| Webhook | A server-to-server notification containing the Paymob payment result. |
| E-ticket | An electronic ticket for a confirmed seat with a unique code represented by a QR code. |
| EGP | Egyptian pound, used for all cinema prices. |

### 3. User requirements and permissions

| User | Responsibilities |
| --- | --- |
| Visitor | Browse films, showtimes, trailers, seat availability, snacks and policy pages. Register or sign in. |
| Customer | Reserve and edit seats, order snacks, pay through Paymob Test, view booking history and tickets, release reservations, cancel eligible bookings, join a waitlist and manage notifications and profile details. |
| Staff | Search and manage bookings, create walk-in reservations under the staff account, record counter payment outcomes and print tickets. |
| Administrator | Manage films, posters, trailers, halls, seats, showtimes, users, snack inventory and snack orders. View reports, manage bookings, cancel screenings and review payments that need administrative attention. |

Staff and administrators authenticate through the same sign-in interface. Access is determined by the active user's role and is enforced by the backend. Public registration creates customer accounts.

| ID | User requirement |
| --- | --- |
| UR-01 | Visitors can discover films, watch trailers, browse showtimes and refreshments, and inspect cinema information. |
| UR-02 | Customers can register, sign in, update their profiles and access their own booking history. |
| UR-03 | Customers can choose, edit and release seats, preview the view from a selected seat and see the remaining reservation time. |
| UR-04 | Customers can pre-order refreshments and review their booking total. |
| UR-05 | Customers can complete online test payment, retry an eligible declined payment and view e-tickets. |
| UR-06 | Customers can cancel eligible bookings, join or leave the waitlist and manage seat offers and notifications. |
| UR-07 | Staff can assist walk-in visitors, manage bookings, record counter payments and print individual tickets. |
| UR-08 | Administrators can manage the film catalog, featured homepage banner, halls, seats, screenings, accounts, snacks and inventory. |
| UR-09 | Administrators can view operational reports, manage screening cancellations and resolve payment review cases. |
| UR-10 | All users can use a clear and responsive interface with appropriate privacy, security and error handling. |

### 4. System overview

The application consists of a React/Vite browser client, an Express API and a PostgreSQL database accessed through Prisma. The client presents customer and operations workspaces. The API provides authentication, catalog, booking, checkout, waitlist, notification, account and administration services. Paymob Test provides hosted online checkout, and YouTube provides optional embedded trailers. Azure App Service hosts the application and serves the compiled frontend and API. The [technical guide](TECHNICAL_GUIDE.md) describes the architecture and configuration in greater detail.

### 5. Functional system requirements

| ID | The system shall |
| --- | --- |
| FR-01 | Register customers using a name, unique normalized email and a password of 8–128 characters. Reject invalid and duplicate registration data. |
| FR-02 | Authenticate active accounts and allow sign-out, with protected navigation determined by the authenticated role. |
| FR-03 | Restore the authenticated session after a page refresh while the token remains valid, and request sign-in when the token expires or becomes invalid. |
| FR-04 | Allow customers to update their own name and email, verifying the current password before an email change and rejecting duplicate emails. |
| FR-05 | Display Now Showing and Upcoming movies separately and exclude archived movies from both listings. |
| FR-06 | Allow movie searches by title and filtering by genre, with a screening-date filter for Now Showing films. |
| FR-07 | Present a movie's poster, description, genre, language, duration, age rating and supported YouTube trailer where available. |
| FR-08 | Let visitors select a movie, date, hall and future scheduled showtime, including through the quick-booking control. Upcoming movies shall remain unavailable for booking. |
| FR-09 | Display the selected hall's active seats, availability, selection and applicable ticket price. Allow visitors to inspect seating before signing in to reserve. |
| FR-10 | Create a pending booking for distinct available seats selected by a signed-in customer or staff member, showing its hold deadline and countdown. |
| FR-11 | Restore the owner's held seats when returning from checkout, including through browser Back. |
| FR-12 | Allow seat changes on the same active unpaid booking, keeping its original deadline and saved snacks. Preserve the original reservation if the seat change fails. |
| FR-13 | Allow immediate release of an eligible unpaid reservation and obtain confirmation before releasing a previous hold when changing screenings. Block seat edits and release during pending payment or payment review. |
| FR-14 | Expire unpaid reservations at their hold deadline, release the allocated seats, cancel pending snack drafts and exclude expired reservations from customer booking history. |
| FR-15 | Display snacks and drinks with descriptions, images, prices and applicable sizes, organized by product category. Explain that pre-orders take place during booking. |
| FR-16 | Allow the booking owner to save or modify optional snack quantities before payment. Reject unavailable items or quantities above stock without discarding the previous saved draft. |
| FR-17 | Calculate ticket subtotal, itemized snack subtotal and booking total using server-side prices and validated quantities. Display these amounts before payment. |
| FR-18 | Open hosted Paymob Test checkout for eligible customer-owned reservations with at least one minute remaining, and redirect the customer to the gateway. |
| FR-19 | Validate the signed callback against the intended payment, order, integration, transaction, amount and booking before confirming an online payment. |
| FR-20 | Prevent duplicate active payment sessions and protect the seat selection during the bounded online payment verification period. Display the current verification status. |
| FR-21 | Record a declined payment without confirming the booking or deducting stock. Allow retry or seat editing while the original hold is still valid. |
| FR-22 | Flag a verified successful payment that cannot be reconciled with an eligible booking for administrative review, without issuing invalid tickets or reclaiming seats assigned to another customer. |
| FR-23 | Confirm the reserved seats and applicable snack order following a successful eligible payment, deduct stock once, issue one unique ticket per seat and notify the booking owner. |
| FR-24 | Show the customer their active pending, confirmed and cancelled bookings, with reference, movie, hall, time, seats, status and total. Allow eligible holds to be continued or released. |
| FR-25 | Let the booking owner view confirmed e-tickets, including each unique ticket code and its QR code. |
| FR-26 | Allow an authorized booking owner, staff member or administrator to cancel eligible pending or confirmed bookings at least 24 hours before a scheduled screening. Release seats, update applicable snack/payment records and notify the owner. |
| FR-27 | Allow customers to join the waitlist for a full upcoming showtime, requesting 1–10 adjacent seats and an optional seat type. Reject duplicate active requests and unsupported seat groups. |
| FR-28 | Let customers view active waitlist entries, queue positions, offers and past requests, and leave an active waitlist entry. |
| FR-29 | Match available active seats to waiting requests in queue order, subject to the adjacent seat count and preferred type. Reserve matching seats as an offer and notify the customer. |
| FR-30 | Allow the customer to accept their own unexpired offer, convert it to a new pending booking and held allocations, and open checkout. |
| FR-31 | Expire unanswered offers and release their seats. Retain unmatched waitlist requests as history when the screening starts or becomes unavailable. |
| FR-32 | Display the customer's own in-app booking, cancellation, waitlist and administrative notifications. Support marking individual or all notifications as read and opening the waitlist from an offer notification. |
| FR-33 | Let staff and administrators search bookings by reference, customer or film, filter by booking/payment status, date and showtime, and inspect booking details. Provide an explicit filter for expired bookings. |
| FR-34 | Allow staff to reserve seats and optional snacks for walk-in visitors under the assisting staff account, without requiring visitor account information. Audit the reservation. |
| FR-35 | Let the responsible staff member record confirmed counter cash, simulated card approval or simulated card decline after verifying the hold and expected total. Retain an eligible hold after a card decline. |
| FR-36 | Let staff continue or release their own active walk-in reservation and view confirmed tickets after eligible payment. |
| FR-37 | Allow staff to print one receipt per confirmed seat containing cinema name, movie, hall, Cairo showtime, seat number, booking reference, payment method, QR code and ticket code. |
| FR-38 | Provide an admin dashboard with total bookings, today's successful-payment revenue, confirmed occupancy by hall and showtime, scheduled and cancelled screenings and recent non-expired bookings. |
| FR-39 | Let administrators add and edit movies, upload posters, enter trailer URLs, set status, archive and restore movies. |
| FR-40 | Let administrators create, rename, duplicate and activate or deactivate halls. Duplicate the seating layout without copying showtimes or bookings. |
| FR-41 | Let administrators add, bulk-create, edit, activate or deactivate seats and reset seating layouts subject to impact confirmation and record preservation. |
| FR-42 | Let administrators create and edit future showtimes and cancel scheduled screenings. Reject invalid prices, unavailable halls or movies, and overlapping screenings in the same hall. |
| FR-43 | Require review, explicit confirmation and a reason before canceling screenings or applying administrative changes that cancel affected screenings. Preserve history, release allocations, close waitlist requests and notify affected users of the reason and relevant compensation. |
| FR-44 | Let administrators add, edit and delete eligible snack products, upload images, set prices and stock, and change product availability. Preserve products referenced by historical orders. |
| FR-45 | Let administrators inspect snack orders and update their fulfillment status. |
| FR-46 | Let administrators search accounts and change roles and active status. Prevent self-demotion or deactivation from account management and protect administrative access under concurrent changes. |
| FR-47 | Let administrators review flagged payments, confirm eligible verified bookings, deny bookings or record an eligible refund. Require a confirmed decision and reason and audit it. |
| FR-48 | Display About Us, FAQ, Contact Us, Returns and Refunds, Privacy Policy and Terms and Conditions pages. |
| FR-49 | Display understandable loading, empty, success, validation and failure states, allow eligible retries and obtain confirmation for consequential actions. |
| FR-50 | Let administrators select a Now Showing movie and upload or replace its landscape homepage banner. Display the corresponding movie title, description and booking action on the home page. When the selected movie becomes unavailable, use a suitable default banner and movie or public browsing action. |
| FR-51 | Display an inline 3D auditorium perspective from the most recently selected seat in the 2D map. Allow horizontal and vertical viewing through pointer, touch and keyboard controls at a fixed viewing angle. Preserve selected seat IDs and booking state when opening or leaving the preview. |
| FR-52 | Derive the 2D and 3D seating positions from the hall's existing row labels and seat numbers, including missing seats and a central aisle. Keep actual selection and availability on the 2D map and use the existing reservation and checkout operations. |

### 6. Domain requirements and business rules

| ID | Rule |
| --- | --- |
| DR-01 | A showtime belongs to one movie and one hall. Its end time is calculated from the movie duration. Overlapping scheduled screenings in the same hall are prohibited. Different halls may screen the same film simultaneously. |
| DR-02 | A hall has unique row and seat-number combinations. A seat has at most one allocation per showtime, in held, offered or confirmed state. |
| DR-03 | A reservation is held up to ten minutes or until the showtime starts, whichever is sooner. Editing seats retains its original deadline. |
| DR-04 | Paymob Test checkout requires at least 60 seconds remaining. Payment verification can extend the seat protection by up to two minutes, capped at showtime. Following a decline, the original deadline applies. |
| DR-05 | Booking states are Pending, Confirmed, Cancelled and Expired. Payment states are recorded separately. Unpaid reservations cannot be confirmed by an unverified or ineligible payment. |
| DR-06 | All prices are in EGP. The booking total is the sum of booked seat prices and saved snack quantities multiplied by their unit prices. Stock is checked at draft save and confirmation. |
| DR-07 | Ordinary cancellation closes when fewer than 24 hours remain. An active unpaid hold can be released separately. An eligible cancelled confirmed snack order may restore stock, subject to fulfillment state. |
| DR-08 | Waitlist entry is allowed for a full, bookable screening until showtime. Customers request 1–10 consecutive seats in the same row. Offers last up to 15 minutes, or until showtime. Accepting an offer creates a new hold lasting up to ten minutes. |
| DR-09 | Online customer payments use Paymob Test. Staff use cash records or simulated card-terminal results. Actual online charges and automated live refunds are outside scope. |
| DR-10 | Each confirmed seat receives one unique ticket. Duplicate or retried callbacks must not produce additional tickets. |
| DR-11 | Administrative emergency closure can occur inside the normal cancellation cutoff. Preserve affected screening and booking history, release allocations and notify affected booking and waitlist users. |
| DR-12 | Existing historical bookings and orders must retain their required data references. Movies can be archived, and halls or seats can be deactivated. |
| DR-13 | Interpret and display screening dates and times in the Africa/Cairo timezone, including daylight-saving changes. |

### 7. Non-functional requirements

These requirements distinguish product, organizational and external constraints as described in Lecture 3. Numeric performance and availability criteria are acceptance targets for the demonstration environment. Measurements that remain pending are identified in Section 10.

#### 7.1 Product requirements

| ID | Attribute | Requirement and acceptance criterion |
| --- | --- | --- |
| NFR-01 | Performance | Under normal warmed-up operation, ten consecutive requests per public health and movie catalog endpoint should each complete within two seconds. The 95th percentile of ten valid login requests should be within three seconds. Measure a cold startup separately. |
| NFR-02 | Concurrency | For 24 simultaneous requests for one seat, exactly one shall succeed and 23 shall receive a conflict. For 24 simultaneous requests for distinct available seats, all 24 shall succeed. Check the corresponding unique holds in the database. |
| NFR-03 | Reliability | Duplicate, conflicting, invalid or expired booking and payment requests shall result in no duplicate tickets, double reservations, negative stock or unauthorized confirmation. Verify repeat-callback and concurrent-request tests. |
| NFR-04 | Recovery | A failed seat swap or snack draft update shall preserve the previously saved valid state. A declined payment shall preserve an eligible original hold and stock. Released or expired holds shall become available on the next relevant availability check or background cleanup. |
| NFR-05 | Availability | The hosted website and public API shall be reachable throughout the scheduled demonstration while the provisioned Azure app and database are operational. Check health once per minute for a 30-minute demonstration window. Continuous production uptime has not been measured. |
| NFR-06 | Authentication | Active-account status, authentication, role and ownership shall be enforced for protected operations. JWTs expire after one hour. Passwords are stored using salted scrypt hashes. Further sign-in attempts are limited after ten failed attempts within five minutes for the same IP and email. |
| NFR-07 | Confidentiality | Credentials, password hashes and payment secrets shall remain outside public API responses, source control and client bundles. Customers shall access only their own protected account, bookings, tickets, waitlist and notifications. |
| NFR-08 | Usability | Seat states shall be visually distinguishable and accessible by labels. The booking workflow shall display the selected screening, seats, countdown, prices and primary action at the relevant step. Verify reserve, edit, release and checkout tasks. |
| NFR-09 | Accessibility and compatibility | Provide labeled fields, keyboard-operable controls, accessible status feedback and visible focus. Inspect main workflows at 390×844, 768×1024, 1366×768 and 1920×1080 on a current Chromium-based browser. Wide tables and seat maps may use scoped horizontal scrolling. |
| NFR-10 | Storage and persistence | Support JPG, PNG, WEBP and GIF uploads up to 5 MiB. Uploaded images shall remain retrievable at their stored URLs after restart or redeployment. Verify one uploaded poster and snack image before and after a controlled restart. |
| NFR-11 | Data integrity | Booking confirmation, cancellation, seat allocation and stock changes shall preserve consistency through transactions. Database constraints shall prevent duplicate allocations, ticket codes and conflicting showtimes. |
| NFR-12 | Print compatibility | For N confirmed walk-in seats, produce N individual receipt pages, each with readable ticket details and its own QR code. Verify page count and an 80 mm-wide print preview. |
| NFR-20 | 3D performance | Load the 3D renderer on demand. In a local browser benchmark with 50, 150 and 300 seats, target a ready preview within two seconds and at least 30 frames per second during a look gesture on the reference test computer. Record desktop and mobile-emulated results separately. |
| NFR-21 | 3D compatibility and accuracy | Keep the 2D map usable if 3D is unavailable. Support desktop and mobile viewports, preserve the selected seat, and derive illustrative room proportions and sightlines from the seating layout. Actual surveyed hall dimensions are outside the current scope. |

#### 7.2 Organizational requirements

| ID | Attribute | Requirement |
| --- | --- | --- |
| NFR-13 | Implementation | Use React/Vite, Node.js/Express, PostgreSQL and Prisma, with reproducible dependency lockfiles and versioned database migrations. |
| NFR-14 | Maintainability | Keep frontend presentation, backend feature logic and data access organized by responsibility. Use a dedicated feature branch and individual commits and review changes through pull requests. |
| NFR-15 | Verification | Run backend tests against an isolated PostgreSQL database, frontend unit and component tests, lint, build and browser workflows through CI before deploying main. Run stress checks against a dedicated local test database. |
| NFR-16 | Documentation | Maintain the SRS, editable UML diagrams, README with setup and deployed link, technical guide, milestones and Scrum records. Track requirements and changes through GitHub issues, commits and PRs. |

#### 7.3 External requirements

| ID | Attribute | Requirement |
| --- | --- | --- |
| NFR-17 | Payment security and interoperability | Collect online card details only on Paymob's hosted Test gateway. Verify signed callbacks and use sandbox credentials in the backend. The counter interface shall not request card details. Verify valid and altered callbacks. |
| NFR-18 | Hosting and integrations | Serve the deployed web application and API over HTTPS on Azure App Service with hosted PostgreSQL. Support valid YouTube trailer embeds and report unavailable external services without creating invalid bookings. |
| NFR-19 | Privacy | Request only the account and booking information needed to deliver cinema services. Publish privacy and refund policies. Walk-in visitors shall not need to supply account or personal data. |

### 8. Main scenarios and expected results

The following scenarios specify normal and exceptional outcomes for customer, staff and administrator workflows. They serve as acceptance checks for both the implemented behavior and future regression testing.

| Scenario | Expected outcome | Related requirements |
| --- | --- | --- |
| Visitor chooses a movie, screening and seats | Show only bookable screenings and accurate seat availability. Sign-in is required to reserve. | FR-05–10 |
| User selects multiple seats and opens the 3D perspective | Preview the view from the most recently selected seat. Allow looking around at a fixed focal length. Return to the 2D map with all selected seats preserved. | FR-51–52, NFR-21 |
| 3D rendering is unavailable | Display an unavailable-preview message and allow the user to return to the 2D map and continue booking. | FR-49, FR-51, NFR-21 |
| Two customers select the same seat at the same time | Exactly one hold succeeds. The other receives a conflict and can choose another seat. | FR-10, NFR-02–03 |
| Multiple customers select different available seats | All 24 requests in the defined concurrency test succeed and create distinct holds. | NFR-02, NFR-11 |
| User opens checkout, presses Back and edits seats | Restore the current hold. Save changes on the same booking with the original deadline and saved snacks. | FR-11–12, DR-03 |
| Replacement seats become unavailable while editing | Reject the edit and preserve the original reservation and snack draft. | FR-12, NFR-04 |
| User changes the movie or showtime while seats are held | Ask for confirmation before releasing previous unpaid holds. Keeping the previous reservation preserves it. A payment awaiting verification blocks the change. | FR-13 |
| User leaves checkout without paying | Allow immediate eligible release. Otherwise expire the booking after the hold deadline, release the seats and cancel the pending snacks. Hide the expired booking from customer history. | FR-13–14 |
| User requests excessive snack quantities | Reject the stock conflict and retain the previously saved order. | FR-16 |
| Snack stock changes before confirmation | Recheck stock at confirmation. The booking must not confirm or issue tickets if fulfillment fails. If a verified online payment succeeded, retain it for administrative review. | FR-16–17, FR-22–23 |
| Less than one minute remains before hold expiry | Block Paymob session initiation and allow the user to select seats again after expiry. | FR-18, DR-04 |
| Customer clicks Paymob Test | Open hosted test checkout with validated booking and totals. Block duplicate active sessions and edits during payment verification. | FR-18–20 |
| Payment is declined | Record a failed attempt and return to checkout. Permit retry or seat editing while the original hold remains valid. | FR-21 |
| Original timer expires during payment | Protect seats for the defined verification grace period, ending by showtime. Confirm only an eligible verified success. If the protected hold ends and confirmation becomes invalid, flag a verified success for review. | FR-20–23, DR-04 |
| Callback has an invalid signature or mismatched order, integration or amount | Reject or disregard the callback without confirming the booking. | FR-19, NFR-17 |
| Valid success callback is repeated | Maintain one successful confirmation, one inventory deduction and one ticket per confirmed seat. | FR-19, FR-23, NFR-03 |
| Show seats or quote change while the gateway session is opening | Reject registration of the outdated checkout session and require a new eligible attempt. | FR-18–20 |
| A declined or late transaction subsequently reports success | Retain the verified payment for review. An edited or ineligible original order shall not issue tickets or reclaim seats reassigned to another customer. | FR-22, FR-47 |
| Paymob is unavailable or the user closes the hosted page | Display the current error or waiting state. Keep the booking unconfirmed until payment is verified, released or expired. | FR-18–21, FR-49 |
| Payment succeeds and is verified | Confirm the booking and seats, update stock, notify the owner and display one QR e-ticket per confirmed seat. | FR-23–25 |
| Customer cancels at least 24 hours before a scheduled screening | Apply cancellation eligibility and payment checks, release seats, update eligible snack/payment records and send the cancellation notification. | FR-26, DR-07 |
| Customer tries ordinary cancellation less than 24 hours before the screening | Reject ordinary cancellation. An eligible unpaid hold may still be released, and administrators can cancel the screening through the emergency process. | FR-13, FR-26, FR-43 |
| Customer joins a waitlist while seats are available | Reject the request and direct them to normal seat booking. Reject impossible adjacent seat counts or duplicate active entries. | FR-27 |
| Requested adjacent seats become available | Match a suitable waiting entry, reserve exactly the requested group temporarily and send an actionable offer notification. | FR-29, DR-08 |
| Customer accepts a waitlist offer | Verify the offer owner and expiry, convert the offered seats into a pending booking and open checkout with a new timer. | FR-30 |
| Waitlist offer expires or the movie begins without a suitable offer | Release expired offer allocations, continue matching where applicable and retain request history. Unmatched customers do not receive a new seat-offer notification. | FR-31–32 |
| Staff starts walk-in booking | Record the booking under the assisting staff account, with no visitor account required. | FR-34 |
| Staff records cash or simulated card approval | Confirm only after the expected total and hold are validated, record the counter payment, issue tickets and allow printing. | FR-35–37 |
| Staff records simulated card decline | Leave the booking unconfirmed and allow an eligible card retry or cash payment before expiration. | FR-35 |
| Staff prints a booking of two confirmed seats | Produce two separate receipt pages, each with its matching seat, reference and QR code. | FR-37, NFR-12 |
| Two admins schedule overlapping films in the same hall | One valid screening is scheduled. The overlapping request receives a conflict. Simultaneous screenings in different halls are allowed. | FR-42, DR-01 |
| Admin duplicates an existing hall | Copy only its seating layout under a new name. Keep existing showtimes and booking history with the original hall. | FR-40 |
| Admin cancels a showtime, archives a movie, deactivates a hall or resets affected seats | Review affected screenings and require confirmation and a reason. Revalidate the impact, preserve history, release affected allocations and send appropriate booking and waitlist notifications. | FR-39–43, DR-11–12 |
| Admin reviews a verified but unfulfilled payment | Confirm only when the original seats and total are still eligible. Otherwise allow denial and an eligible internal refund record. Audit the decision. | FR-47 |
| Admin changes role or disables an account | Apply the new permissions or active status on subsequent protected requests. Reject self-demotion or self-deactivation through account management. | FR-46, NFR-06 |
| Admin selects a featured movie and uploads its banner | Preview and save the paired movie and artwork, show the updated homepage consistently after refresh and reject a movie that is not Now Showing. | FR-50, NFR-10 |
| Customer enters incorrect credentials or refreshes the page | Reject invalid credentials, limit repeated failures, restore a valid session and require sign-in when the token is invalid or expires. | FR-02–04, NFR-06 |
| Uploaded product image disappears after a restart | Record the persistence failure, restore the affected file and retest storage with a controlled restart. | FR-39, FR-44, NFR-10 |

### 9. External interfaces, system models and evolution

- React/Vite web interface and Express JSON API. The deployed frontend and backend share an origin. Local development uses ports 5173 and 5000.
- Three.js and React Three Fiber render the optional seat perspective in the browser using the existing seat data. The physical aisle is a visual layout convention and the existing booking and waitlist allocation rules remain applicable.
- PostgreSQL stores users, catalog, schedules, seats, bookings, allocations, payments, tickets, snack orders, waitlists, notifications and audit records using Prisma.
- Paymob Test provides hosted checkout and a signed HTTP callback. YouTube supplies optional embedded trailers.
- The browser provides printing for staff tickets. Azure provides hosting and persistent file storage for uploaded posters and snack photos.

#### System models

- [Domain class diagram](UML.drawio) — models and relationships between the cinema's records.
- [Use case diagram](Use%20case%20%281%29.drawio) — customer, visitor, staff, administrator and external payment interactions.
- [Reserve seats](Sequence%20for%20reserving.drawio), [checkout](Sequence%20for%20payment%20and%20checkout.drawio) and [booking cancellation](Sequence%20for%20booking%20cancellation.drawio) sequence diagrams — normal and exceptional interactions.

The database contains User, Movie, Hall, Seat, Showtime, Booking, BookingSeat, SeatAllocation, Payment, Ticket, Snack, SnackOrder, SnackOrderItem, WaitlistEntry, WaitlistOffer, Notification and AuditLog. The [Prisma schema](../backend/prisma/schema.prisma) defines their relationships and identifiers.

#### Assumptions and evolution

The system manages one cinema, uses a shared hosted database and requires connectivity to the external services relevant to a given workflow. Development requires Node.js, PostgreSQL and a supported modern browser. The deployed environment requires valid test gateway configuration, persistent image storage and operating Azure resources.

Potential future capabilities include live payment and refund processing, physical ticket scanning, dedicated receipt and card-terminal hardware, multi-cinema operation and standalone snack purchases. These are outside the current release scope.

### 10. Requirements verification and acceptance

The table links requirements to the available tests or outstanding acceptance checks. The [technical guide](TECHNICAL_GUIDE.md) records test commands and measured results.

| Requirement IDs | Verification |
| --- | --- |
| FR-01–04, NFR-06–07 | Backend authentication and account tests, and Playwright session refresh and logout. |
| FR-05–09, DR-01, DR-13 | Backend public movie, booking and showtime tests, frontend Cairo time and trailer URL tests. Inspect catalog filters and trailer playback manually. |
| FR-10–14, DR-02–05, NFR-02–04, NFR-11 | Backend booking, checkout and cancellation tests, Playwright reserve/edit/release flow and the two 24-request stress scenarios. |
| FR-15–17, DR-06 | Backend snack and checkout tests, frontend category tests and visual inspection of the itemized summary. |
| FR-18–23, FR-47, NFR-03, NFR-17 | Backend Paymob, checkout and admin booking tests. Final deployed Paymob Test checkout remains a release acceptance check. |
| FR-24–26, DR-07, DR-10 | Backend account, booking cancellation and checkout tests, frontend cancellation-policy tests and checkout browser workflows. |
| FR-27–32, DR-08 | Backend waitlist, notification and cancellation tests. Verify the complete notification-to-offer acceptance workflow on the deployed site. |
| FR-33–37, DR-09, NFR-12 | Backend admin booking and checkout tests, and Playwright staff cash checkout with QR ticket and two-page receipt verification. |
| FR-38 | Backend dashboard tests. |
| FR-39–43, DR-01, DR-11–12 | Backend admin movie, hall, showtime and booking management tests. |
| FR-44–45 | Backend admin snack and customer snack tests. Verify uploaded product images in the live menu. |
| FR-46 | Backend admin user tests for role restrictions, access changes and administrative lockout protection. |
| FR-48–49, NFR-08–09, NFR-19 | Browser and manual inspection of customer/admin workflows, policy links, keyboard interaction and specified viewport sizes. Full acceptance inspection is pending. |
| FR-50 | Backend admin movie tests and the browser workflow for selecting a featured movie, uploading its banner and reloading the homepage. |
| FR-51–52, NFR-20–21 | Frontend layout and camera tests, Playwright verification of inline preview and preserved multi-seat selection, and the local 50-, 150- and 300-seat desktop/mobile-emulated benchmark. |
| NFR-01, NFR-05 | Production response and availability targets require measurement. Previous deployment endpoint timings and local stress evidence are recorded in the technical guide. |
| NFR-10 | Local upload integration tests passed. The deployment owner confirmed a newly uploaded image survived an Azure restart on December 29. Earlier missing images still require re-upload. |
| NFR-13–16 | Repository, versioned dependencies and migrations, GitHub history, CI workflow and final documentation review. |
| NFR-18 | December 29 CI and Azure deployment passed. Check live endpoints and Paymob Test following the last release. |

The integrated local backend suite passed 155 tests. Both concurrency scenarios passed on December 29. The final UI and homepage banner changes passed 14 frontend tests, four browser workflows, lint and build, including the two-ticket print check and a banner upload and refresh check. The December 29 main deployment passed CI and Azure deployment. Final changes remain pending merge. The acceptance checks above are recorded separately from completed development tests.

The UGRF branch passed 18 frontend tests, four browser workflows, lint and production build locally. All six 3D benchmark cases met the local performance targets. Physical mobile-device testing and deployed performance measurements remain future verification work.
