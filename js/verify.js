$(document).ready(function() {
    // the link of the email only shows this page: confirming is this POST
    $("#verifyfrm").submit(function(e) {
        e.preventDefault();
        var form = $(this);
        $("#error").html(N.getLangData().LOADING);
        N.json.post("/pages/verify.json.php", form.serialize(), function(d) {
            $("#error").html(d.message);
            if (d.status == "ok") {
                form.hide();
                setTimeout(function() {
                    window.location.href = d.redirect;
                }, 1500);
            }
        });
    });
});
