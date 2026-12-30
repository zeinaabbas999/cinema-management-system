# Scrum Meeting Minutes

- **Development methodology:** Agile Scrum
- **Scrum Master:** Zeina Ahmed Abbass
- **Project agreement date:** November 4, 2026

The team works in increments, maintains the GitHub project backlog, reviews completed features and plans the next tasks during Scrum meetings. Each feature is developed on a dedicated branch and integrated through a pull request.

## Meeting 1 – Project Planning & Requirements

**Date:** November 4, 2026
**Time:** 3:00 PM
**Duration:** 1.5 hours
**Attendees:** All four project members

### Agenda

- Discuss the project idea and overall objectives.
- Establish the general project plan.
- Identify functional and non-functional requirements.
- Discuss collaboration and version control.

### Discussion and Activities

- Agreed on developing a single-cinema booking and management website.
- Established the general project plan and divided the overall work among the team members.
- Identified the functional requirements, including movie browsing, seat reservations, bookings, payments, tickets, snack ordering, and administration.
- Discussed non-functional requirements such as security, usability, reliability, and maintainability.
- Discussed GitHub Education and available student benefits and tools.

### Challenges and Considerations

- The project included several customer-facing and administrative features that needed to work together.
- The team needed to establish a clear division of responsibilities to support parallel development.

### Decisions

- Use React and Vite for the frontend.
- Use Node.js and Express for the backend.
- Use PostgreSQL and Prisma for database management.
- Use GitHub for version control and team collaboration.
- Divide feature development among team members according to their responsibilities.

### Action Items

- Establish the shared database and backend foundation.
- Prepare the repository for individual feature development.
- Begin working on the assigned project responsibilities.

### Meeting Outcome

- Project scope and initial requirements established.
- Technology stack selected.
- Initial task distribution agreed upon.
- Project agreement reached on November 4, 2026, during the first meeting.

---

## Meeting 2 – Database Setup & Development Preparation

**Date:** November 24, 2026
**Time:** 12:00 PM
**Duration:** 2.5 hours
**Attendees:** All four project members

### Agenda

- Establish the shared database structure.
- Configure the backend foundation.
- Prepare the repository for parallel feature development.

### Discussion and Activities

- Worked on designing and setting up the project database.
- Configured Prisma and the database connection.
- Established the initial database structure and development foundation.
- Prepared the shared backend environment so that each team member could begin implementing their assigned features independently.
- Discussed coordination of database changes and shared backend conventions.
- Agreed to postpone detailed UI implementation until a dedicated team session.

### Challenges and Considerations

- The shared database and backend structure needed to support different features being developed independently.
- Database changes and shared conventions needed to remain coordinated to avoid integration conflicts.

### Decisions

- All members would work on their assigned features independently using the agreed shared architecture.
- Database changes would be coordinated across the team.
- The UI would be developed collaboratively in a later meeting.

### Action Items

- Continue individual feature development using the shared backend foundation.
- Coordinate required database changes.
- Prepare for the collaborative UI development session.

### Meeting Outcome

- Shared database and backend foundation established.
- Development environment prepared for parallel feature implementation.

---

## Meeting 3 – Initial UI Design & Development

**Date:** November 30, 2026
**Time:** 12:30 PM
**Duration:** 5 hours
**Attendees:** All four project members

### Agenda

- Establish the overall visual direction of the application.
- Design and implement the initial user interface.
- Coordinate the customer-facing and administrative interfaces.

### Discussion and Activities

- Worked collaboratively on the overall UI of the cinema management system.
- Established the general visual structure and layout of the application.
- Worked on the customer and administrative interfaces.
- Coordinated shared design decisions to maintain consistency across the different project features.
- Continued individual feature implementation using the agreed design direction.

### Challenges and Considerations

- The different application features needed a consistent interface and visual structure.
- The customer and administrative interfaces needed to follow a common design direction.

### Decisions

- Follow the agreed visual direction when developing individual features.
- Maintain consistency between the different frontend sections.

### Action Items

- Continue developing assigned application features.
- Follow the agreed UI structure and design decisions.
- Integrate individual frontend contributions into the shared application.

### Meeting Outcome

- Initial UI foundation established.
- Common frontend design direction agreed upon.
- Individual feature development continued.

---

## Meeting 4 – CI/CD & Deployment Planning

**Date:** December 15, 2026
**Attendees:** Project team

### Agenda

- Improve the project's development and integration workflow.
- Establish automated checks for code changes.
- Discuss the requirements for cloud deployment.
- Coordinate the remaining project documentation and testing work.
- Assign responsibility for CI/CD and deployment work.

### Discussion and Activities

- Discussed setting up a CI/CD workflow using GitHub Actions.
- Discussed automated checks to support code quality and integration.
- Discussed the remaining requirements for deploying the application to a cloud environment.
- Assigned responsibility for implementing the CI/CD pipeline and handling cloud deployment to one team member.
- Identified the need for a hosted PostgreSQL database and production environment configuration.
- Coordinated the remaining work, including UML diagrams, project documentation, and application testing.

### Challenges and Considerations

- The project needed an automated workflow to check code changes and support reliable integration.
- Deployment required additional configuration for cloud hosting, production environment variables, and database connectivity.
- The team also needed to complete the supporting design documentation and verify the application's functionality.

### Decisions

- GitHub Actions would be used to automate the project's development checks and deployment workflow.
- One team member would independently handle CI/CD setup and cloud deployment while also contributing one UML diagram.
- The other team members would focus on the remaining UML diagrams, project documentation, and application testing.

### Action Items

- Implement and verify the CI/CD pipeline.
- Prepare the Azure hosting environment and production database.
- Complete the remaining UML diagrams and project documentation.
- Continue testing the application and addressing identified issues.

### Meeting Outcome

- CI/CD and deployment responsibilities assigned.
- Remaining documentation and testing responsibilities coordinated.
- Final project activities organized.

---

## Project Progress After Meeting 4

Following the December 15 meeting, the team continued working independently on different project responsibilities.

### 1. CI/CD Pipeline and Deployment

**Responsible:** Sheraz Essam

The assigned team member independently handled the CI/CD and cloud deployment work.

**CI/CD Pipeline**

- Created and configured the GitHub Actions workflow.
- Added automated backend tests.
- Added frontend unit tests, linting, and production build checks.
- Prepared the deployment package.
- Configured automated deployment to Azure through GitHub Actions.
- Verified the workflow and its automated checks.

**Cloud Deployment**

- Provisioned the Azure cloud resources required by the application.
- Created and configured the Azure PostgreSQL Flexible Server and project database.
- Configured production environment variables and application settings.
- Connected the backend to the hosted PostgreSQL database.
- Deployed the application to Azure App Service on December 20, 2026.
- Prepared and populated the production database with demonstration data.
- Verified that the deployed application was accessible and that movie and showtime data could be retrieved.

**UML Contribution**

- Prepared one UML diagram as part of the project's system design documentation.

### 2. UML Diagrams and Project Documentation

**Responsible:** Zeina Ahmed

While the CI/CD and deployment work was being completed, the other team members focused on the remaining design and documentation activities.

Activities included:

- Preparing the remaining UML diagrams to represent the system's structure and behavior.
- Completing the project's technical and supporting documentation.
- Organizing and reviewing documentation for the final project submission.

### 3. Application Testing

**Responsible:** Sarah and Jana

The other team members also worked on testing and validating the application.

Activities included:

- Testing implemented application features.
- Checking the functionality of different customer and administrative workflows.
- Identifying and addressing issues.
- Verifying the integrated application.

### 4. Final Project Outcomes

- CI/CD pipeline successfully configured and verified.
- Application successfully deployed to Azure on December 20, 2026.
- Hosted PostgreSQL database configured and populated with demonstration data.
- Deployed website and database connectivity verified.
- Initial UML diagrams and project documentation prepared.
- Core application testing and deployment verification completed. Final integration and documentation updates continued as described below.

---

## Project Progress After December 20

**Period:** December 20–29, 2026

Work recorded in the repository during this period included:

- Resolving seat reservation expiry, checkout retry, seat-edit and session restoration issues.
- Connecting waitlist acceptance to checkout and adding actionable booking and waitlist notifications.
- Adding administrative payment review, hall duplication, screened-showtime cancellation with customer notifications, upcoming movies and trailer playback.
- Implementing staff walk-in booking, cash and simulated card-terminal checkout and ticket printing.
- Adding automated component and Playwright browser coverage, improving snack categories, refining checkout and waitlist controls, and testing one printed receipt per ticket.
- Adding administrator controls for selecting and uploading a matching homepage movie banner, with a browser verification of the updated homepage.
- Addressing the concurrent showtime scheduling failure and overlapping Azure deployments. Pull request #88 merged on December 29. The subsequent [main workflow](https://github.com/zeinaabbas999/cinema-management-system/actions/runs/52516467282) passed both testing and deployment.

### Final project status

The application is deployed, and the core implementation and integrated tests are complete. The final UI refinements and documentation are being prepared for review. Remaining production checks include an end-to-end Paymob Test checkout, restoration and persistence verification of uploaded images, and deployment verification after the final merge. The team's existing GitHub backlog, pull requests and individual contributions record implementation ownership and progress.

## UGRF development follow-up

- Developed and reviewed a 3D seat perspective alongside the existing 2D seat map.
- Refined the prototype into an inline view with a smooth transition, fixed seated camera and touch controls.
- Verified that returning to the map preserves seat selection and the existing checkout workflow.
- Ran frontend and browser tests, lint, build and local performance benchmarks. The next step is pull request review followed by deployment and testing on physical mobile devices.
