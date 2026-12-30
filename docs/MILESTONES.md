# Project Milestones

## Project Overview

The Cinema Management System is a single-cinema web application that allows customers to browse movies, reserve seats, complete payments, receive tickets, manage bookings, order snacks, and join a waitlist.

It also provides staff and administrators with interfaces to manage cinema operations according to their permissions.

## Milestone 1 – Project Planning & Requirements

**Date:** November 4, 2026  
**Status:** Completed

- Defined the project scope and objectives.
- Established the general development plan.
- Identified functional requirements.
- Identified non-functional requirements.
- Discussed GitHub Education and collaboration tools.
- Established the initial division of responsibilities among team members.

## Milestone 2 – Database & Backend Foundation

**Date:** November 24, 2026  
**Status:** Completed

- Established the PostgreSQL database.
- Configured Prisma ORM.
- Prepared the shared backend structure.
- Established the foundation for independent feature development.
- Coordinated database and backend conventions.

## Milestone 3 – Initial UI Design & Development

**Date:** November 30, 2026  
**Status:** Completed

- Collaboratively worked on the overall application UI.
- Established the visual direction.
- Worked on the customer and administrative interfaces.
- Coordinated shared frontend design decisions.

## Milestone 4 – Feature Development & Integration

**Period:** November–December 2026  
**Status:** Integrated on main on December 29, 2026. Final UI refinements await merge.

- Implemented customer-facing functionality.
- Implemented administrative management functionality.
- Developed booking, seat reservation, and ticket-related features.
- Implemented snack ordering and waitlist functionality.
- Developed and integrated individual features according to the team's task distribution.
- Used GitHub branches and pull requests for collaboration.
- Continued integrating individual contributions into the main application.
- Worked on resolving integration issues and verifying the combined system.
- Integrated Paymob Test checkout, reservation editing and expiry, waitlist notifications, staff walk-in booking and counter payments, administrative payment review, and cinema screening management.

## Milestone 5 – System Design, Documentation & Testing

**Period:** December 2026  
**Status:** Core testing completed. Final documentation and production checks in progress.

- Prepared UML diagrams to represent the system's structure and behavior.
- Worked on the project's technical and supporting documentation.
- Tested implemented application features.
- Reviewed the functionality of the integrated system.
- Identified issues and areas requiring further verification.
- Continued validating the application before final submission.
- Passed 155 backend tests locally and both 24-request seat concurrency scenarios. Added frontend component testing and Playwright browser tests. Passed the final branch's 14 frontend tests, four browser tests, lint and build locally.

**Team contributions:**
- One team member contributed to the UML documentation by preparing one UML diagram alongside their CI/CD and deployment responsibilities.
- The other team members worked on the remaining UML diagrams, project documentation, and application testing.

## Milestone 6 – CI/CD Pipeline

**Period:** December 15–21, 2026  
**Status:** Completed

- Established the GitHub Actions CI/CD workflow.
- Configured automated backend testing.
- Configured frontend unit testing, linting, and production build checks.
- Added component and end-to-end browser checks to the existing workflow. Serialized deployment jobs to avoid overlapping Azure deployments.
- Prepared the application deployment package.
- Configured the workflow to support automated deployment to Azure.
- Verified the workflow and its automated checks.

**Individual responsibility:** The CI/CD pipeline was independently implemented and configured by the team member assigned this responsibility.

## Milestone 7 – Cloud Deployment & Production Database

**Date:** December 20, 2026  
**Status:** Deployed; final end-to-end verification remains in progress.

- Created and configured the hosted PostgreSQL database.
- Configured the production environment variables and application settings.
- Connected the deployed backend to the Azure PostgreSQL database.
- Deployed the application to Azure App Service.
- Configured the application to serve the production frontend and backend.
- Verified deployed website and public database-backed endpoints. The December 29 main workflow passed testing and Azure deployment.
- Final sandbox payment verification, uploaded-image storage restoration and verification, and deployment of the last UI refinements remain.


## Final Deliverable

A cloud-deployed, functional single-cinema booking and management web application with customer, staff, and administrator functionality.

Final submission includes the SRS, updated editable UML diagrams, technical guide, milestone and Scrum records, and evidence from the automated testing and deployment pipeline. Production checks and final documentation review remain before discussion.

## UGRF extension – 3D seat perspective

**Status:** Implemented and tested locally; pending review and deployment.

- Added an inline auditorium perspective to the existing 2D seat selection flow.
- Used existing hall seating records to place rows and seats, with a shared central aisle layout.
- Added seated camera controls, a smooth transition, responsive rendering and on-demand loading.
- Passed 18 frontend tests, four browser tests, lint and build. Benchmarked 50, 150 and 300 seats at desktop and mobile-emulated viewport sizes.
