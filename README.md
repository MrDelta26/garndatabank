# Retro Archive Terminal

A free-hosted, retro terminal-style fictional archive with:
- One shared Supabase Auth reader login.
- Server-verified passwords for individual folders and documents.
- Private Supabase Storage files.
- Short-lived signed download links created only after the database grants access.

## What you need

- A free GitHub account (for hosting).
- A free Supabase account (for authentication, database and private file storage).
- A desktop browser and a few minutes to configure the project.

No purchased domain and no self-managed server are required.

## Part A — Create the Supabase project

1. Create a project at https://supabase.com/ and choose the Free plan.
2. Save the database password somewhere safe.
3. In the project dashboard, open **SQL Editor**.
4. Open `supabase/setup.sql` from this package, copy all its contents into the SQL Editor, and run it.
5. Open **Project Settings → API** (or **API Keys** in the newer dashboard).
6. Copy the Project URL and the **publishable key** (or legacy `anon` key). Never use the `service_role` or secret key in the website.

## Part B — Create the shared reader login

1. In Supabase, open **Authentication → Users**.
2. Choose **Add user** / **Create new user**.
3. Create one shared email and password, for example an address you control specifically for the archive.
4. If email confirmation is enabled, confirm the user in the dashboard or configure the project so the shared account can sign in.
5. Give readers the shared credentials privately or publish them as part of the fictional experience.

Supabase's password sign-in uses an email address. The archive login screen therefore asks for the shared account email and password. Everyone uses the same account.

**Security trade-off:** because every reader shares one account, unlocks are shared too. If one reader unlocks a file, other readers using that same account may also be able to open it. This is inherent in a single shared login. For independent reader progress, use individual accounts instead.

## Part C — Configure the website

1. Open `config.js`.
2. Replace the two placeholder strings:
   - `supabaseUrl` with your Supabase Project URL.
   - `supabaseAnonKey` with your publishable/anon key.
3. Save the file.

The publishable/anon key is intended for browser use. Do not paste a `service_role` key or database password into `config.js`.

## Part D — Add folders and access codes

In Supabase **SQL Editor**, run SQL like the following. Replace the sample text and passwords.

```sql
-- Create a folder.
with new_folder as (
  insert into public.archive_folders (code, title, description, sort_order)
  values ('DIR-001', 'General Records', 'Low-level archive materials.', 1)
  returning id
)
insert into public.archive_access_codes (target_type, target_id, password_hash)
select 'folder', id, crypt('YOUR-FOLDER-PASSWORD', gen_salt('bf'))
from new_folder;
```

For a second folder, repeat with a new code/title/password.

To create a document inside a folder, first get the folder UUID:

```sql
select id, code, title from public.archive_folders order by sort_order;
```

Then use its UUID below:

```sql
-- Replace FOLDER-UUID with the actual folder UUID.
with new_doc as (
  insert into public.archive_documents
    (folder_id, code, title, description, storage_path, sort_order)
  values
    ('FOLDER-UUID', 'DOC-001', 'Recovered Correspondence',
     'A letter recovered from the east wing.', 'DOC-001/letter.pdf', 1)
  returning id
)
insert into public.archive_access_codes (target_type, target_id, password_hash)
select 'document', id, crypt('YOUR-DOCUMENT-PASSWORD', gen_salt('bf'))
from new_doc;
```

The folder code unlocks the directory listing. Each document still has its own separate code before its contents can be opened.

### Important when choosing passwords

- Use a different password for each folder/document.
- Avoid using passwords that appear in the website source.
- Passwords are stored as bcrypt hashes by PostgreSQL, not as readable text.
- If you lose an access code, set a new hash by updating the matching row in `archive_access_codes`.

Example reset:

```sql
update public.archive_access_codes
set password_hash = crypt('NEW-ACCESS-CODE', gen_salt('bf'))
where target_type = 'document'
  and target_id = 'DOCUMENT-UUID';
```

## Part E — Upload protected files

1. In Supabase, open **Storage**.
2. Open the private bucket named `archive-files` (created by the SQL setup).
3. Upload the file using the exact path entered in `archive_documents.storage_path`.
   - Example: for `DOC-001/letter.pdf`, create folder `DOC-001` and upload `letter.pdf` inside it.
4. Keep the bucket private. Do not make it public.

Supported browser-openable formats include PDF, PNG, JPG, TXT and common audio/video formats. A browser may download some formats instead of displaying them.

## Part F — Publish free with GitHub Pages

1. Create/sign into GitHub at https://github.com/.
2. Create a new **public** repository, for example `my-fictional-archive`.
3. Upload the website files from this package to the repository root:
   - `index.html`
   - `style.css`
   - `config.js`
   - `app.js`
   - Do not upload the `supabase` folder unless you want the SQL setup visible in the public repo. It contains no passwords, but you can keep it locally.
4. In the repository, open **Settings → Pages**.
5. Under **Build and deployment**, choose **Deploy from a branch**.
6. Choose branch `main` and folder `/ (root)`, then save.
7. Wait for GitHub Pages to publish. Your URL will look like:
   `https://YOUR-GITHUB-USERNAME.github.io/my-fictional-archive/`

The GitHub repository must be public for standard GitHub Pages on the Free plan. That is okay for the frontend because real access control is enforced by Supabase and the private Storage bucket. Never place secret keys or unpublished files in the repository.

## Test before announcing the URL

1. Open the published URL in a private/incognito window.
2. Confirm the shared login works.
3. Confirm folders and document titles appear after login.
4. Try a wrong folder password: it should be rejected.
5. Try the correct folder password: files in that folder should open.
6. Try a wrong document password: it should be rejected.
7. Try the correct document password: only that document should open.
8. Copy a private Storage object URL and open it while signed out: it should not be publicly accessible.
9. Test on a second browser/device.

## How to add future leaks

For each new leak:
1. Upload the file to the private `archive-files` bucket.
2. Insert its metadata into `archive_documents`.
3. Insert a bcrypt hash into `archive_access_codes`.
4. Publish a small clue that leads readers to the relevant access code.

## Limitations and practical notes

- Supabase Free has quotas and may pause projects after a period of inactivity. Check the current plan limits before launch.
- GitHub Pages is static hosting; Supabase provides the server-side authentication and authorization.
- With one shared login, reader unlock progress is shared across everyone using that login.
- Readers can save or copy content after legitimately opening it. This system controls access; it cannot prevent screenshots or redistribution.
- The website currently lists folder and document titles to authenticated readers, while the actual file contents remain private until unlocked.
- If you want the directory itself to conceal the existence/titles of locked documents, that can be added as a later feature.

## If something does not work

- **"Invalid login credentials":** check the shared email/password in Supabase Auth → Users.
- **No folders appear:** check that you inserted at least one row into `archive_folders`.
- **Wrong code always rejected:** check the matching `archive_access_codes` row has the correct `target_type` and UUID.
- **File fails to open:** check that the Storage bucket is named exactly `archive-files` and the uploaded object path exactly matches `storage_path`.
- **Not configured screen:** check the two values in `config.js` and make sure there are no extra quotes or spaces.
- **Supabase permission error:** rerun `supabase/setup.sql` and inspect the Supabase logs.

This starter is a functional foundation, not a security audit. Before using it for genuinely sensitive information, have the database policies reviewed.
