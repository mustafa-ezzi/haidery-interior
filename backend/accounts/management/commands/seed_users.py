from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model

from accounts.models import Dimension

User = get_user_model()

class Command(BaseCommand):
    help = "Seed default tenant users"

    def handle(self, *args, **kwargs):
        # Seed the Haidery Interiors company user.
        # Change email/password before first production run.
        defaults = [
            {
                "email": "mohammad@erp.com",
                "password": "1234567",
                "tenant_id": "UG",
                "username": "mohammad",
            },
        ]

        for u in defaults:
            user = User.objects.filter(email=u["email"]).first()
            if user is None:
                User.objects.create_user(
                    username=u["username"],
                    email=u["email"],
                    password=u["password"],
                    tenant_id=u["tenant_id"],
                )
                self.stdout.write(self.style.SUCCESS(f'User created: {u["email"]}'))
            else:
                user.set_password(u["password"])
                user.username = u["username"]
                user.tenant_id = u["tenant_id"]
                user.save()
                self.stdout.write(
                    self.style.SUCCESS(f'User updated (password reset): {u["email"]}')
                )

            dimension = Dimension.objects.filter(code=u["tenant_id"], is_active=True).first()
            if dimension:
                user.allowed_dimensions.add(dimension)


