from django.urls import path
from . import views

urlpatterns = [
    path('', views.home, name='home'),
    path('saqlash/', views.save_calculation, name='save'),
    path('ochirish/<int:pk>/', views.delete_calculation, name='delete'),
    path('tarixni-tozalash/', views.clear_history, name='clear'),
    path('tarix/<int:pk>/', views.load_calculation, name='load'),
    path('ulashish/<str:token>/', views.shared_view, name='shared'),
    path('statistika/', views.stats_view, name='stats'),
]
