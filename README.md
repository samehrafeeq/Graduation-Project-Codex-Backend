<div align="center">

# خدماتي — Khadamati Backend API

<p>
  <img src="https://nestjs.com/img/logo-small.svg" width="80" alt="NestJS Logo" />
</p>

**منصة سوق إلكتروني للخدمات بين البائعين والمشترين**

A buyer-seller **services marketplace** backend built with NestJS, featuring KYC verification, OTP-based phone verification via WhatsApp, and role-based access control.

![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?style=for-the-badge&logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8-4479A1?style=for-the-badge&logo=mysql&logoColor=white)
![TypeORM](https://img.shields.io/badge/TypeORM-0.3-FE0803?style=for-the-badge&logo=typeorm&logoColor=white)
![JWT](https://img.shields.io/badge/JWT-Auth-000000?style=for-the-badge&logo=jsonwebtokens&logoColor=white)
![WhatsApp](https://img.shields.io/badge/WhatsApp-OTP-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)

</div>

---

## Table of Contents

- [Features](#-features)
- [Tech Stack](#-tech-stack)
- [Architecture](#-architecture)
- [Getting Started](#-getting-started)
- [Environment Variables](#-environment-variables)
- [Database Schema](#-database-schema)
- [API Reference](#-api-reference)
- [Project Structure](#-project-structure)
- [Scripts](#-scripts)
- [License](#-license)

---

## Features

| Feature | Description |
| --- | --- |
| **User Registration** | Separate flows for buyers and sellers with validation |
| **JWT Authentication** | Secure token-based auth with role-based access control |
| **KYC Verification** | Sellers must submit ID documents + selfie for admin review |
| **OTP via WhatsApp** | 6-digit OTP codes sent via WhatsApp for phone verification |
| **Admin Dashboard** | Stats, seller approval/rejection, buyer management |
| **WhatsApp Integration** | Full WhatsApp session management (QR pairing, send messages) |
| **File Uploads** | Avatar and KYC document uploads with Multer |
| **Auto Seeder** | Default admin account created on first startup |
| **Arabic Messages** | All user-facing validation and error messages in Arabic |

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Framework** | [NestJS 11](https://nestjs.com/) (TypeScript) |
| **Database** | MySQL 8 via [`mysql2`](https://www.npmjs.com/package/mysql2) |
| **ORM** | [TypeORM 0.3](https://typeorm.io/) |
| **Authentication** | JWT ([`@nestjs/jwt`](https://www.npmjs.com/package/@nestjs/jwt)) + [Passport](http://www.passportjs.org/) |
| **Password Hashing** | [bcrypt](https://www.npmjs.com/package/bcrypt) |
| **Validation** | [`class-validator`](https://github.com/typestack/class-validator) + [`class-transformer`](https://github.com/typestack/class-transformer) |
| **File Uploads** | [Multer](https://www.npmjs.com/package/multer) (disk storage) |
| **WhatsApp** | [`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys) |
| **QR Code** | [`qrcode`](https://www.npmjs.com/package/qrcode) |
| **Static Files** | [`@nestjs/serve-static`](https://www.npmjs.com/package/@nestjs/serve-static) |

---

## Architecture

```
┌─────────────┐     ┌──────────────┐     ┌──────────────┐
│   Client    │────▶│  NestJS API  │────▶│    MySQL     │
│  (Frontend) │◀────│  (Port 3000) │◀────│  (khadamati) │
└─────────────┘     └──────┬───────┘     └──────────────┘
                           │
                    ┌──────▼───────┐
                    │  WhatsApp    │
                    │  (Baileys)   │
                    └──────────────┘
```

### Business Logic Flow

```
Buyer Registration ──▶ Active immediately ──▶ OTP sent ──▶ Phone verified

Seller Registration ──▶ Pending status ──▶ KYC docs uploaded
     ──▶ OTP sent ──▶ Phone verified ──▶ Admin reviews KYC
     ──▶ Approved (Active) / Rejected
```

---

## Getting Started

### Prerequisites

- **Node.js** >= 18.x
- **npm** >= 9.x
- **MySQL** 8.x
- **WhatsApp** account (for OTP functionality)

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/samehrafeeq/Graduation-Project-Codex-Backend.git
cd Graduation-Project-Codex-Backend

# 2. Install dependencies
npm install

# 3. Create environment file
cp .env.example .env
# Edit .env with your database credentials and secrets

# 4. Create the MySQL database
mysql -u root -p -e "CREATE DATABASE khadamati;"

# 5. Start the development server
npm run start:dev
```

The API will be available at `http://localhost:3000/api`

---

## Environment Variables

Create a `.env` file in the root directory:

```env
# Server
PORT=3000
CORS_ORIGINS=http://localhost:8080,http://localhost:5173

# Database
DB_HOST=localhost
DB_PORT=3306
DB_USERNAME=root
DB_PASSWORD=your_password
DB_DATABASE=khadamati

# Environment
NODE_ENV=development

# JWT
JWT_SECRET=your-super-secret-key
JWT_EXPIRES_IN=7d

# Admin Seed
ADMIN_EMAIL=admin@khadamati.com
ADMIN_PASSWORD=Admin@123456
ADMIN_NAME=مدير النظام
ADMIN_PHONE=0500000000
```

> **Note:** In `development` mode, TypeORM auto-synchronizes the schema. In `production`, migrations are used instead.

---

## Database Schema

### Users Table

| Column | Type | Description |
| --- | --- | --- |
| `id` | `INT` (PK, Auto) | Primary key |
| `name` | `VARCHAR` | Full name |
| `email` | `VARCHAR` (Unique) | Email address |
| `phone` | `VARCHAR` (Unique) | Phone (Egyptian format: `20XXXXXXXXXX`) |
| `password` | `VARCHAR` | Bcrypt hashed (excluded from responses) |
| `role` | `ENUM` | `buyer` \| `seller` \| `admin` |
| `status` | `ENUM` | `pending` \| `active` \| `rejected` \| `suspended` |
| `avatar` | `VARCHAR` (Nullable) | Avatar file path |
| `country` | `VARCHAR` (Nullable) | Country |
| `city` | `VARCHAR` (Nullable) | City |
| `bio` | `TEXT` (Nullable) | Bio / description |
| `isPhoneVerified` | `BOOLEAN` | Phone verification status |
| `createdAt` | `TIMESTAMP` | Auto-generated |
| `updatedAt` | `TIMESTAMP` | Auto-updated |

### KYC Table

| Column | Type | Description |
| --- | --- | --- |
| `id` | `INT` (PK, Auto) | Primary key |
| `userId` | `INT` (FK → users) | OneToOne relation |
| `idDocumentFront` | `VARCHAR` (Nullable) | ID document file path |
| `selfieImage` | `VARCHAR` (Nullable) | Selfie file path |
| `status` | `ENUM` | `not_submitted` \| `pending` \| `verified` \| `rejected` |
| `rejectionReason` | `TEXT` (Nullable) | Reason for rejection |
| `reviewedBy` | `INT` (Nullable) | Admin user ID |
| `reviewedAt` | `TIMESTAMP` (Nullable) | Review timestamp |
| `createdAt` | `TIMESTAMP` | Auto-generated |

### OTPs Table

| Column | Type | Description |
| --- | --- | --- |
| `id` | `INT` (PK, Auto) | Primary key |
| `userId` | `INT` (FK → users) | ManyToOne relation |
| `code` | `VARCHAR` | 6-digit OTP code |
| `type` | `VARCHAR` | Default: `phone_verification` |
| `expiresAt` | `TIMESTAMP` | Expires 10 minutes after creation |
| `isUsed` | `BOOLEAN` | Whether the OTP has been used |
| `createdAt` | `TIMESTAMP` | Auto-generated |

---

## API Reference

> All endpoints are prefixed with `/api`

### Authentication — `/api/auth`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/auth/register/buyer` | — | Register a new buyer account |
| `POST` | `/auth/register/seller` | — | Register a new seller account |
| `POST` | `/auth/register/seller/kyc/:userId` | — | Upload KYC documents (multipart) |
| `POST` | `/auth/verify-otp` | — | Verify OTP code |
| `POST` | `/auth/resend-otp/:userId` | — | Resend OTP to user's phone |
| `POST` | `/auth/login` | — | Login (buyers & sellers) |
| `POST` | `/auth/admin/login` | — | Admin-only login |
| `GET` | `/auth/me` | JWT | Get current user profile |

### Users — `/api/users`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/users/profile` | JWT | Get own profile |
| `PATCH` | `/users/profile` | JWT | Update profile |
| `POST` | `/users/avatar` | JWT | Upload avatar (multipart) |

### KYC — `/api/kyc`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/kyc/status` | JWT + Seller | Get own KYC status |

### Admin — `/api/admin`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/admin/stats` | JWT + Admin | Dashboard statistics |
| `GET` | `/admin/sellers` | JWT + Admin | List all sellers with KYC |
| `GET` | `/admin/sellers/pending` | JWT + Admin | List pending sellers |
| `GET` | `/admin/buyers` | JWT + Admin | List all buyers |
| `POST` | `/admin/sellers/:id/approve` | JWT + Admin | Approve seller & KYC |
| `POST` | `/admin/sellers/:id/reject` | JWT + Admin | Reject seller (body: `reason`) |

### WhatsApp Admin — `/api/admin/whatsapp`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/admin/whatsapp/status` | JWT + Admin | Connection status |
| `GET` | `/admin/whatsapp/qr` | JWT + Admin | Get QR code for pairing |
| `POST` | `/admin/whatsapp/connect` | JWT + Admin | Initiate connection |
| `POST` | `/admin/whatsapp/disconnect` | JWT + Admin | Disconnect & clear session |
| `POST` | `/admin/whatsapp/send` | JWT + Admin | Send WhatsApp message |

### Request/Response Examples

<details>
<summary><b>POST /api/auth/register/buyer</b></summary>

**Request Body:**
```json
{
  "name": "أحمد محمد",
  "email": "ahmed@example.com",
  "phone": "01012345678",
  "password": "securePass123",
  "country": "مصر",
  "city": "القاهرة",
  "bio": "مشتري جديد"
}
```

**Response:**
```json
{
  "message": "تم التسجيل بنجاح",
  "userId": 1
}
```
</details>

<details>
<summary><b>POST /api/auth/login</b></summary>

**Request Body:**
```json
{
  "email": "ahmed@example.com",
  "password": "securePass123"
}
```

**Response:**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIs...",
  "user": {
    "id": 1,
    "name": "أحمد محمد",
    "email": "ahmed@example.com",
    "role": "buyer",
    "status": "active"
  }
}
```
</details>

<details>
<summary><b>POST /api/auth/verify-otp</b></summary>

**Request Body:**
```json
{
  "userId": 1,
  "code": "123456"
}
```
</details>

---

## Project Structure

```
src/
├── main.ts                    # App bootstrap (port, CORS, validation pipe)
├── app.module.ts              # Root module (imports all feature modules)
├── app.controller.ts          # Root health-check controller
├── app.service.ts             # Root service
│
├── auth/                      # Authentication module
│   ├── auth.module.ts
│   ├── auth.controller.ts     # Register, login, OTP, profile endpoints
│   ├── auth.service.ts        # Auth business logic
│   ├── jwt.strategy.ts        # Passport JWT strategy
│   └── dto/                   # RegisterBuyerDto, RegisterSellerDto, LoginDto, VerifyOtpDto
│
├── users/                     # Users module
│   ├── users.module.ts
│   ├── users.controller.ts    # Profile & avatar endpoints
│   ├── users.service.ts       # User CRUD operations
│   ├── dto/                   # UpdateProfileDto
│   └── entities/
│       └── user.entity.ts     # User TypeORM entity
│
├── kyc/                       # KYC verification module
│   ├── kyc.module.ts
│   ├── kyc.controller.ts      # KYC status endpoint
│   ├── kyc.service.ts         # KYC business logic
│   └── entities/
│       └── kyc.entity.ts      # KYC TypeORM entity
│
├── otp/                       # OTP module
│   ├── otp.module.ts
│   ├── otp.service.ts         # OTP generation, verification, WhatsApp delivery
│   └── entities/
│       └── otp.entity.ts      # OTP TypeORM entity
│
├── admin/                     # Admin module
│   ├── admin.module.ts
│   ├── admin.controller.ts    # Dashboard, seller/buyer management
│   └── admin.service.ts       # Admin business logic
│
├── whatsapp/                  # WhatsApp integration module (Global)
│   ├── whatsapp.module.ts
│   ├── whatsapp.controller.ts # QR, connect, disconnect, send endpoints
│   └── whatsapp.service.ts    # Baileys WhatsApp client management
│
├── seeder/                    # Database seeder module
│   ├── seeder.module.ts
│   └── seeder.service.ts      # Seeds default admin on startup
│
├── common/                    # Shared utilities
│   ├── decorators/
│   │   ├── current-user.decorator.ts  # @CurrentUser() param decorator
│   │   └── roles.decorator.ts         # @Roles() metadata decorator
│   ├── guards/
│   │   ├── jwt-auth.guard.ts          # JWT authentication guard
│   │   └── roles.guard.ts             # Role-based authorization guard
│   ├── enums/
│   │   └── role.enum.ts               # Role, AccountStatus, KycStatus enums
│   └── utils/
│       └── phone.util.ts             # Egyptian phone number normalizer
│
└── migrations/                # TypeORM migrations (production)
```

---

## Scripts

| Script | Description |
| --- | --- |
| `npm run start` | Start the application |
| `npm run start:dev` | Start in watch mode (development) |
| `npm run start:debug` | Start in debug mode |
| `npm run start:prod` | Start in production mode |
| `npm run build` | Build the project |
| `npm run lint` | Run ESLint with auto-fix |
| `npm run format` | Format code with Prettier |
| `npm test` | Run unit tests |
| `npm run test:watch` | Run tests in watch mode |
| `npm run test:cov` | Run tests with coverage |
| `npm run test:e2e` | Run end-to-end tests |

---

## Roles & Permissions

| Role | Registration | Login | Profile | KYC | Admin Panel |
| --- | --- | --- | --- | --- | --- |
| **Buyer** | `/register/buyer` | `/login` | Yes | — | — |
| **Seller** | `/register/seller` | `/login` (if active) | Yes | Required | — |
| **Admin** | Seeded on startup | `/admin/login` | Yes | — | Full access |

---

## License

This project is part of a **Graduation Project** and is not licensed for commercial use.
