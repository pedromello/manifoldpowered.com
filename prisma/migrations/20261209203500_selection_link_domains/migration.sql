CREATE TABLE "selection_link_domains" (
  "hostname" VARCHAR(253) NOT NULL,
  CONSTRAINT "selection_link_domains_pkey" PRIMARY KEY ("hostname")
);

INSERT INTO "selection_link_domains" ("hostname") VALUES ('coelhoawards.com');
