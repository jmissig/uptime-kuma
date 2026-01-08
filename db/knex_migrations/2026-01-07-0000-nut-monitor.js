exports.up = function (knex) {
    return knex.schema
        .alterTable("monitor", function (table) {
            table.string("nut_ups_name").defaultTo(null);
            table.string("nut_up_statuses").defaultTo("OL");
        });
};

exports.down = function (knex) {
    return knex.schema.alterTable("monitor", function (table) {
        table.dropColumn("nut_ups_name");
        table.dropColumn("nut_up_statuses");
    });
};
