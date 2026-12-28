-- Test data for the template checks: users, projects, posts with BBCode, comments, PMs, votes.
-- Messages are stored HTML-escaped, as the site does (htmlspecialchars before INSERT).
-- Passwords: tester/tester123 (the others are never used to log in).
INSERT INTO users(username,password,name,surname,email,birth_date) VALUES
 ('tester',  crypt('tester123', gen_salt('bf',7)),'Test','Er','t@example.com','1990-01-01'),
 ('other',   crypt('other1234', gen_salt('bf',7)),'Oth','Er','o@example.com','1991-02-02'),
 ('news',    crypt('newsnews1', gen_salt('bf',7)),'N','N','n@example.com','1990-01-01'),
 ('deleted', crypt('deleted12', gen_salt('bf',7)),'D','D','d@example.com','1990-01-01'),
 ('ada',     crypt('adaada123', gen_salt('bf',7)),'Ada','Lovelace','a@example.com','1985-12-10'),
 ('linus',   crypt('linus1234', gen_salt('bf',7)),'Linus','T','l@example.com','1980-12-28'),
 ('grace',   crypt('grace1234', gen_salt('bf',7)),'Grace','Hopper','g@example.com','1986-12-09');

INSERT INTO groups(description,name) VALUES ('A project about compilers and other nerd stuff','compilers'),('issues','issue'),('news','newsp');
INSERT INTO groups_owners("from","to") VALUES (1,1),(1,2),(1,3);
INSERT INTO groups_members("from","to") VALUES (2,1),(5,1);
INSERT INTO special_users(role,counter) VALUES ('GLOBAL_NEWS',3),('DELETED',4);
INSERT INTO special_groups(role,counter) VALUES ('ISSUE',2),('GLOBAL_NEWS',3);

INSERT INTO followers("from","to") VALUES (1,2),(2,1),(1,5),(1,6),(1,7),(5,1),(6,1);

UPDATE profiles SET biography = 'Just a tester. I write **tests** for a living.',
                    quotes = 'Talk is cheap. Show me the code.',
                    website = 'https://example.com', github = 'https://github.com/example'
 WHERE counter = 1;

INSERT INTO interests("from",value) VALUES (1,'php'),(1,'postgres'),(1,'css');

INSERT INTO posts("from","to",message,time) VALUES
 (5,5,'Analytical engines are fun. #math #history', now() - interval '3 days'),
 (2,1,'Hey [user]tester[/user], did you see the new release? #release', now() - interval '2 days'),
 (6,6,'> **linus:**
> Talk is cheap. Show me the code.

Here it is:
```c
#include <stdio.h>
int main(void) {
    printf("hello, nerdz\n");
    return 0;
}
```', now() - interval '1 day'),
 (7,7,'Found the first actual bug today. #history
[spoiler=what was it?]
A moth.
[/spoiler]', now() - interval '20 hours'),
 (3,3,'<big>NERDZ news</big>: the site now runs on PHP 8.5 and has a new template.', now() - interval '10 hours'),
 (1,1,'hello **world** from the [minimal](https://example.com) template!
A second line, with *italic*, <u>underline</u> and ~~strike~~.
#css #php', now() - interval '3 hours'),
 (5,1,'Longer post to test wrapping and the expand behaviour. ' || repeat('Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ', 12), now() - interval '1 hour');

INSERT INTO comments("from","to",hpid,message,time) VALUES
 (2,1,6,'nice! #css', now() - interval '2 hours'),
 (5,1,6,'> **tester:**
> hello world

hello to you', now() - interval '90 minutes'),
 (1,1,6,'thanks [user]ada[/user] :heart:', now() - interval '80 minutes'),
 (6,6,3,'compiles fine', now() - interval '23 hours');

INSERT INTO groups_posts("from","to",message,time) VALUES (1,1,'Welcome to the **compilers** project. #compilers', now() - interval '5 hours');
INSERT INTO groups_comments("from","to",hpid,message,time) VALUES (2,1,1,'first!', now() - interval '4 hours');
INSERT INTO pms("from","to",message,time) VALUES (2,1,'hi there, how are you?', now() - interval '2 hours'),(1,2,'all good, building a new template', now() - interval '1 hour'),(2,1,'cool, show me!', now() - interval '30 minutes');
-- a second conversation, older and with nothing to read: /pm.php?with=ada opens it, not the first
INSERT INTO pms("from","to",message,time,to_read) VALUES (1,5,'the notes about the engine are great', now() - interval '1 day', FALSE);
INSERT INTO thumbs(hpid,"from","to",vote) VALUES (6,2,1,1),(6,5,1,1),(3,1,6,1);
-- the fifth vote of the post is a notification
INSERT INTO thumbs(hpid,"from","to",vote) VALUES (6,3,1,1),(6,6,1,1),(6,7,1,-1);
INSERT INTO reactions(hpid,"from",reaction) SELECT 6, 5, id FROM reaction_images WHERE name = 'heart';
INSERT INTO bookmarks(hpid,"from") VALUES (3,1);

INSERT INTO oauth2_clients(name,description,secret,redirect_uri,user_id,scope) VALUES ('robot','A robot','sha256:not-the-hash-of-anything','https://example.com/cb',1,'base:read');
-- the public list has only the applications whose owners want it (the migration 026 of nerdz-api)
INSERT INTO oauth2_clients(name,description,secret,redirect_uri,user_id,scope,listed) VALUES ('bridge',E'Comments from elsewhere.\nhttps://example.com/bridge?a=1&amp;b=2.','','https://example.com/cb2',2,'messages:read messages:write profile:read projects:read media:read media:write',TRUE);
-- an official one (the migration 027 of nerdz-api): a badge, and the first of the list
INSERT INTO oauth2_clients(name,description,secret,redirect_uri,user_id,scope,listed,official) VALUES ('NERDZ','The app','','https://example.com/cb3',1,'profile:read',TRUE,TRUE);

-- the logged-in test user browses with this template (guests get it as template 0, see stack.sh)
UPDATE profiles SET template = '1', mobile_template = '1' WHERE counter = 1;
