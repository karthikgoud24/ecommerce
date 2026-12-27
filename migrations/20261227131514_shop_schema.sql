create table market.images(file text primary key,image bytea not null check(octet_length(image) between 32 and 350000));
alter table market.images enable row level security;
revoke all on market.images from public;
revoke all on all functions in schema market from public;
