# DripDock

Your wardrobe. Your stylist. Your fashion playground.

- [Status, feature inventory, known issues and roadmap](docs/STATUS.md)
- [Architecture, database and development](docs/ARCHITECTURE.md)
- [Phone app and charging display](docs/PHONE_APP.md)
- [Quick cards and Google Photos](docs/LOOK_STUDIO.md)
- [Garment image pipeline](docs/ATELIER_AUTOMATION.md)

## Original brief

Build a production-quality Progressive Web App called DripDock.

DripDock is an AI-powered wardrobe intelligence platform and personal stylist.

It should NOT feel like a simple clothing catalog.

Primary goal:

Help users dress better using clothes they already own.

Technology:

- React

- TypeScript

- Tailwind CSS

- Supabase Authentication

- Supabase PostgreSQL

- Supabase Storage

Design style:

- Apple-inspired

- Notion-inspired

- COS / Uniqlo aesthetic

- Minimal luxury

- Large whitespace

- Rounded cards

- Smooth animations

- Mobile-first

- Responsive

- iPhone PWA ready

Authentication:

- Sign Up

- Sign In

- Sign Out

- Reset Password

- Edit Profile

Main navigation:

1. Dock (Wardrobe)

2. Upload

3. Stylist

4. Analytics

5. Wishlist

6. Calendar

7. Packing

Wardrobe Features:

- Upload clothing item

- Edit clothing item

- Delete clothing item

- Favorite item

- Search

- Filters

- Category filters

- Color filters

- Brand filters

Clothing fields:

- Image

- Name

- Category

- Brand

- Color

- Material

- Pattern

- Fit

- Occasion

- Season

- Purchase Price

- Purchase Date

- Favorite

- Notes

Categories:

T-Shirts

Shirts

Polos

Hoodies

Jackets

Sweaters

Jeans

Trousers

Shorts

Shoes

Sneakers

Boots

Watches

Rings

Bracelets

Necklaces

Sunglasses

Caps

Bags

Belts

Other accessories

Stylist:

Generate outfits using owned clothing only.

Occasions:

- Casual

- Office

- Business

- Wedding

- Party

- Vacation

- Date Night

- Formal

- Smart Casual

- Travel

- Rainy Day

- Summer

- Winter

Each outfit should include:

- Top

- Bottom

- Shoes

- Accessories

- Outerwear if needed

Provide:

- Compatibility score

- Outfit explanation

Analytics:

- Wardrobe value

- Most worn item

- Least worn item

- Favorite color

- Favorite category

- Cost per wear

- Missing essentials

- Unused purchases

Wishlist:

- Save desired products

- Category

- Price

- Store

- Link

- Priority

Packing Assistant:

Inputs:

- Destination

- Weather

- Trip duration

- Trip type

Output:

Packing checklist using owned clothing

Create modern production-ready UI and routing.

Generate all pages and components.

Connect everything to Supabase.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://drip-dock-ai.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/101da3a5-4ffc-4b4a-ad10-10332f5cbb6e).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
