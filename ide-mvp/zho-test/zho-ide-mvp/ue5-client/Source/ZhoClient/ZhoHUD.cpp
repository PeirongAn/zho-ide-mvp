// Copyright Zho IDE. All Rights Reserved.

#include "ZhoHUD.h"
#include "ZhoClient.h"
#include "Blueprint/UserWidget.h"

AZhoHUD::AZhoHUD()
{
}

void AZhoHUD::BeginPlay()
{
	Super::BeginPlay();
	
	// 创建状态 Widget
	if (StatusWidgetClass)
	{
		StatusWidget = CreateWidget<UZhoStatusWidget>(GetWorld(), StatusWidgetClass);
		if (StatusWidget)
		{
			StatusWidget->AddToViewport(10);
			UE_LOG(LogZhoClient, Log, TEXT("Status widget created"));
		}
	}
	else
	{
		UE_LOG(LogZhoClient, Warning, TEXT("StatusWidgetClass not set"));
	}
}

void AZhoHUD::ToggleStatusPanel()
{
	if (StatusWidget)
	{
		if (StatusWidget->IsVisible())
		{
			StatusWidget->SetVisibility(ESlateVisibility::Hidden);
		}
		else
		{
			StatusWidget->SetVisibility(ESlateVisibility::Visible);
		}
	}
}

void AZhoHUD::SetDataManager(UZhoDataManager* InDataManager)
{
	if (StatusWidget)
	{
		StatusWidget->SetDataManager(InDataManager);
	}
}
